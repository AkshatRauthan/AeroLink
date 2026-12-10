import { Router } from 'express';
import { PaymentController } from '@root/modules/payment/payment.controller';

const router: Router = Router();

router.post('/', PaymentController.process);
router.get('/:id', PaymentController.getById);
router.post('/:id/refund', PaymentController.refund);

export default router;
