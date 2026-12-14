import path from 'path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

import { Logger, CustomError } from '@aerolink/shared';
import { closeNotificationDatabaseConnections, getAllNotificationPrimaryPools } from './notification-db.manager';

/** Runs Notification Service migrations on every primary shard. */
const run = async (): Promise<void> => {
    const directory = path.resolve(__dirname, 'migrations');

    const pools = getAllNotificationPrimaryPools();
    const primaryPools = pools.entries();

    if (pools.length <= 0) {
        throw new CustomError(
            'No notification primary shards reachable for db migration', 500, true
        );
    }

    for (const [shardIndex, primary] of primaryPools) {
        const [batch, migrations] = await primary.migrate.latest({
            directory,
            loadExtensions: ['.js', '.ts'],
        });
        Logger.info(
            migrations.length ? 
            `Notification shard ${shardIndex}: batch ${batch} ran ${migrations.length} migration(s)` :
            `Notification shard ${shardIndex}: already up to date`, {
            shardIndex,
            migrationsRun: migrations.length
        })
    }
};

run()
    .catch((error) => {
        Logger.fatal(
            'Notification database migration failed', {
            stack: error instanceof Error ? error.stack : undefined,
            message: error instanceof Error ? error.message : String(error),
            errorCode: error instanceof CustomError ? error.errorCode : 500,
            isOperational: error instanceof CustomError ? error.isOperational : false,
        })
        process.exitCode = 1;
    })
    .finally(closeNotificationDatabaseConnections);
