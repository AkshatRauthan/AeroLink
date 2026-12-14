import { Router } from 'express';
import bookingRoutes from './bookings';

const router: Router = Router();

router.use('/v1/bookings', bookingRoutes);

export default router;
