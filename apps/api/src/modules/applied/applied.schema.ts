import { APPLICATION_STATUSES, type UpdateAppliedStatusRequest } from '@radar/contracts';
import { Issues, oneOf, readerFor } from '../../lib/validation';

export function parseStatusChange(payload: unknown): UpdateAppliedStatusRequest {
  const issues = new Issues();
  const body = readerFor(payload, issues);
  body.rejectUnknown(['status']);
  const status = body.field('status', oneOf(APPLICATION_STATUSES), { required: true });
  issues.throwIfAny('Invalid application status.');
  return { status: status! };
}
