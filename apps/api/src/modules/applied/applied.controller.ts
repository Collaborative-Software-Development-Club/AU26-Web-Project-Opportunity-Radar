import type { Request, RequestHandler } from 'express';
import { parseListSavedQuery, parseOpportunityId } from '../saved/saved.schema';
import type { AppliedService } from './applied.service';

export type ClerkUserIdOf = (req: Request) => string;

export function createAppliedController(service: AppliedService, clerkUserIdOf: ClerkUserIdOf) {
  const list: RequestHandler = async (req, res) => {
    const query = parseListSavedQuery(req.query);
    const { items, total } = await service.list(clerkUserIdOf(req), query);
    res.json({ data: items, pagination: { total, limit: query.limit, offset: query.offset } });
  };

  const listIds: RequestHandler = async (req, res) => {
    res.json({ data: await service.listIds(clerkUserIdOf(req)) });
  };

  const add: RequestHandler = async (req, res) => {
    await service.add(clerkUserIdOf(req), parseOpportunityId(req.params.opportunityId));
    res.status(204).end();
  };

  const remove: RequestHandler = async (req, res) => {
    await service.remove(clerkUserIdOf(req), parseOpportunityId(req.params.opportunityId));
    res.status(204).end();
  };

  const setStatus: RequestHandler = async (req, res) => {
    await service.setStatus(clerkUserIdOf(req), parseOpportunityId(req.params.opportunityId), req.body.status);
    res.status(204).end();
  };

  return { list, listIds, add, remove, setStatus };
}
