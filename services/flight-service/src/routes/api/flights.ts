import { Router } from 'express';
import { FlightController } from '@root/modules/flight/flight.controller';

const router: Router = Router();

router.get('/airports', FlightController.listAirports);
router.get('/search', FlightController.search);
router.get('/:id', FlightController.getDetails);
router.get('/:id/seats', FlightController.getSeats);
router.post('/:id/seats/verify', FlightController.verifySeat);

export default router;
