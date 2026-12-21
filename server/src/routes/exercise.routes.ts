import { Router } from 'express';
import { generateExerciseDemoVideoHandler } from '../controllers/exercise.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { demoVideoRateLimiter } from '../middleware/rateLimit.middleware';

const router = Router();

router.post('/demo-video', requireAuth, demoVideoRateLimiter, generateExerciseDemoVideoHandler);

export default router;
