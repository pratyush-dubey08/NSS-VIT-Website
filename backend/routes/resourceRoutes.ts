import { upload } from '../controllers/uploadController';
import express from 'express';
import { getResources, createResource, updateResource, deleteResource } from '../controllers/resourceController';
import { authenticate, authorize } from '../middleware/authMiddleware';
import { Role } from '../models/User';

const router = express.Router();

// Volunteers see batch-targeted + all-batch resources; admins see all
router.get('/', (req, res, next) => {
  if (req.headers.authorization) {
    return (authenticate as any)(req, res, next);
  }
  next();
}, getResources);

// Admin routes for managing resources
router.post('/', authenticate, authorize([Role.SUPER_ADMIN, Role.PROGRAM_OFFICER]), upload.single('file'), createResource);
router.put('/:id', authenticate, authorize([Role.SUPER_ADMIN, Role.PROGRAM_OFFICER]), updateResource);
router.delete('/:id', authenticate, authorize([Role.SUPER_ADMIN, Role.PROGRAM_OFFICER]), deleteResource);

export default router;
