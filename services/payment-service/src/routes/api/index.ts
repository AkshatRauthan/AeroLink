import { Router } from 'express';
import paymentRoutes from './payments';

const router: Router = Router();

router.use('/v1/payments', paymentRoutes);

export default router;
