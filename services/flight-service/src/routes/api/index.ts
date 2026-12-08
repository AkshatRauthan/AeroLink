import { Router } from 'express';
import flightRoutes from './flights';

const router: Router = Router();

router.use('/v1/flights', flightRoutes);

export default router;
