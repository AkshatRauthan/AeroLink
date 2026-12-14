import { Router } from 'express';
import { BookingController } from '@root/modules/booking/booking.controller';

const router: Router = Router();

router.get('/', BookingController.listByUser);
router.post('/', BookingController.create);
router.get('/:id', BookingController.getById);
router.patch('/:id/passengers', BookingController.updatePassengers);
router.post('/:id/confirm', BookingController.confirm);
router.post('/:id/cancel', BookingController.cancel);
router.post('/:id/reminder', BookingController.sendReminder);

export default router;
