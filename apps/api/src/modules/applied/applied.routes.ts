import { getAuth } from '@clerk/express';
import { Router, type RequestHandler } from 'express';
import { requireSession } from '../../middleware/auth';
import { createAppliedController, type ClerkUserIdOf } from './applied.controller';
import { createAppliedService } from './applied.service';
import type { AppliedRepository } from './applied.types';

type Dependencies = {
  resolveRepository: () => Promise<AppliedRepository>;
  authenticate?: RequestHandler;
  clerkUserIdOf?: ClerkUserIdOf;
};

const sessionUserId: ClerkUserIdOf = req => getAuth(req).userId!;

export function createAppliedRouter(
  { resolveRepository, authenticate = requireSession, clerkUserIdOf = sessionUserId }: Dependencies,
): Router {
  const controller = createAppliedController(createAppliedService(resolveRepository), clerkUserIdOf);
  const router = Router();

  router.use(authenticate, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/', controller.list);
  router.get('/ids', controller.listIds);
  router.post('/:opportunityId', controller.add);
  router.delete('/:opportunityId', controller.remove);
  return router;
}

let repository: Promise<AppliedRepository> | undefined;
const resolveRepository = () => (repository ??= import('./applied.repository').then(module => module.appliedRepository));

export const appliedRouter = createAppliedRouter({ resolveRepository });
