import type { Knex } from 'knex';
import { uuidv7 } from 'uuidv7';
import { ServerConfig } from '@root/config';
import { CustomError } from '@aerolink/shared';

import { UserRole } from '@root/modules/auth';
import { TokenService } from "@root/modules/token";
import { AuthCache, AuthCacheKeys, AuthCacheTTL } from '@root/infrastructure/cache';
import { runAuthShardTransaction } from '@root/infrastructure/db';
import { SessionRepository } from './session.repository';
import { CreateSessionInput, SessionTokenPair, ISanitizedSession } from './session.types';
import {StatusCodes} from "http-status-codes";


export const SessionService = {
    /**
     * Creates a new session on login: enforces the max-concurrent-sessions
     * limit first (evicting the least-recently-active session via the
     * userId --> sessions sorted set if at capacity), then persists the new
     * session row and refresh token atomically in one shard transaction, and
     * signs an access token.
     *
     * When `trx` is supplied by an outer transaction (e.g. `registerUser`),
     * Redis cache writes are skipped here so the caller can apply them only
     * after the outer transaction commits.
     */
    async createSession(input: CreateSessionInput, trx?: Knex.Transaction): Promise<SessionTokenPair> {
        const sessionsKey = AuthCacheKeys.userSessions(input.userId);

        if (!trx) {
            // checkAndEvictLru does the "at capacity? find oldest? remove it"
            // sequence as one atomic Redis-side operation, so two concurrent
            // logins for the same user can't both read the same victim from
            // separate zCard/zRange calls and both act on it — see cache.manager.ts.
            const lruEvictedSessionId = await AuthCache.checkAndEvictLru(sessionsKey, ServerConfig.MAX_CONCURRENT_SESSIONS_PER_USER);
            if (lruEvictedSessionId) {
                // The sorted-set removal already happened atomically above;
                // revokeSession still handles the DB row, refresh tokens, and
                // blacklist entry for that victim. Its own AuthCache.pull call
                // becomes a harmless no-op here since the member is already gone.
                await this.revokeSession(lruEvictedSessionId, input.userId);
            }
        }

        const id = uuidv7();
        const expiresAt = new Date(Date.now() + ServerConfig.REFRESH_TOKEN_EXPIRY * 1000);

        const persistSession = async (activeTrx: Knex.Transaction) => {
            const session = await SessionRepository.create({
                id,
                userId: input.userId,
                ipAddress: input.ipAddress,
                deviceInfo: input.deviceInfo,
                expiresAt,
            }, activeTrx);

            const { signedToken: refreshToken } = await TokenService.issueRefreshToken(session.id, input.userId, activeTrx);
            return { session, refreshToken };
        };

        const { session, refreshToken } = trx
            ? await persistSession(trx)
            : await runAuthShardTransaction(input.userId, persistSession);

        const accessToken = TokenService.generateAccessToken({
            sub: input.userId,
            role: input.role,
            sessionId: session.id,
        });

        if (!trx) {
            await AuthCache.push(sessionsKey, session.id, Date.now(), AuthCacheTTL.userSessionTTL);
        }

        return { accessToken, refreshToken, session };
    },


    /**
     * Verifies a session: checks if it is present in the storage, is revoked,
     * or has it expired. If passes all checks then returns true else it returns false.
     * Never throws.
     */
    async verifySession(sessionId: string, userId: string, trx?: Knex.Transaction): Promise<boolean> {
        const session = await SessionRepository.findById(sessionId, userId, trx);
        if (!session) return false;
        if (session.userId !== userId) return false;
        if (session.revokedAt != null) return false;
        return session.expiresAt >= new Date();
    },


    /**
     * Refreshes a session: checks for token theft first (a revoked
     * token that is now replaced presented again), and if detected, revokes the entire
     * session immediately and throws rather than issuing new tokens. If the
     * token is clean, rotates it (old token consumed, new one issued) and
     * bumps the session's lastActiveAt inside a single shard transaction, then
     * signs a fresh access token. The sorted-set score is bumped after commit
     * (write-through) so the LRU ordering used for eviction stays accurate.
     */
    async refreshSession(
        oldRefreshToken: string,
        sessionId: string,
        userId: string,
        role: UserRole,
    ): Promise<{ accessToken: string; refreshToken: string }> {
        const theftSessionId = await TokenService.detectTokenTheft(oldRefreshToken, userId);
        if (theftSessionId !== null) {
            await this.revokeSession(theftSessionId, userId);
            throw new CustomError('Refresh token reuse detected — session revoked', 401, true);
        }

        const newRefreshToken = await runAuthShardTransaction(userId, async (trx) => {
            const rotated = await TokenService.rotateRefreshToken(oldRefreshToken, sessionId, userId, trx);
            await SessionRepository.touch(sessionId, userId, trx);
            return rotated;
        });

        await AuthCache.push(AuthCacheKeys.userSessions(userId), sessionId, Date.now(), AuthCacheTTL.userSessionTTL);

        const accessToken = TokenService.generateAccessToken({ sub: userId, role, sessionId });
        return { accessToken, refreshToken: newRefreshToken };
    },


    /** Lists all active sessions for a user — e.g. for a "manage your devices" UI. */
    async getAllUserSessions(userId: string, currSessionId: string): Promise<ISanitizedSession[]> {
        const sessions = await SessionRepository.findAllByUserId(userId);

        return sessions.map((session):ISanitizedSession => ({
            id: session.id,
            ipAddress: session.ipAddress,
            deviceInfo: session.deviceInfo,
            createdAt: session.createdAt,
            lastActiveAt: session.lastActiveAt,
            isCurrentSession: session.id === currSessionId,
        }));
    },


    /**
     * Revokes a single session and every refresh token issued under it
     * atomically inside one shard transaction, then blacklists the sessionId
     * and pulls it out of the userId->sessions sorted set after commit.
     */
    async revokeSession(sessionId: string, userId: string, trx?: Knex.Transaction): Promise<void> {
        const execute = async (activeTrx: Knex.Transaction): Promise<void> => {
            const flag = await this.verifySession(sessionId, userId, activeTrx);
            if (!flag) {
                throw new CustomError('Invalid sessionId provided', StatusCodes.NOT_FOUND);
            }

            await TokenService.revokeAllRefreshTokensForSession(sessionId, userId, activeTrx);
            await SessionRepository.revoke(sessionId, userId, activeTrx);
        };

        if (trx) {
            await execute(trx);
            return;
        }

        await runAuthShardTransaction(userId, execute);
        await Promise.all([
            AuthCache.set(AuthCacheKeys.blacklistedSession(sessionId), true, AuthCacheTTL.blacklistedSessionTTL),
            AuthCache.pull(AuthCacheKeys.userSessions(userId), sessionId),
        ]);
    },


    /**
     * Revokes every session for a user — "logout everywhere". All active
     * sessions and their refresh tokens are revoked in one shard transaction,
     * then Redis blacklists and the userId->sessions sorted set are updated
     * after commit.
     */
    async revokeAllUserSessions(userId: string): Promise<void> {
        const activeSessionIds = await runAuthShardTransaction(userId, async (trx) => {
            const sessions = await SessionRepository.findAllByUserId(userId, trx);
            const activeIds: string[] = [];

            for (const session of sessions) {
                if (session.revokedAt === null) {
                    await TokenService.revokeAllRefreshTokensForSession(session.id, userId, trx);
                    activeIds.push(session.id);
                }
            }

            await SessionRepository.revokeAllByUserId(userId, trx);
            return activeIds;
        });

        await Promise.all([
            ...activeSessionIds.map((sessionId) =>
                AuthCache.set(AuthCacheKeys.blacklistedSession(sessionId), true, AuthCacheTTL.blacklistedSessionTTL),
            ),
            AuthCache.invalidate(AuthCacheKeys.userSessions(userId)),
        ]);
    },

}