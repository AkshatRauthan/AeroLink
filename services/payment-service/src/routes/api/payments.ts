import { Router } from 'express';
import { PaymentController } from '@root/modules/payment/payment.controller';

const router: Router = Router();

router.get('/config', PaymentController.config);
router.post('/razorpay/order', PaymentController.createRazorpayOrder);
router.post('/razorpay/verify', PaymentController.verifyRazorpayPayment);
router.post('/razorpay/webhook', PaymentController.razorpayWebhook);

router.post('/', PaymentController.process);
router.get('/:id', PaymentController.getById);
router.post('/:id/refund', PaymentController.refund);

export default router;
