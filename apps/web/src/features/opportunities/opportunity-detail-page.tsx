import { useParams } from 'react-router';
import { OpportunityPopoutContent } from './components/opportunity-popout-content';

export function OpportunityDetailPage() {
  const { id } = useParams();

  return (
    <section className="rounded-2xl border-2 bg-card">
      <OpportunityPopoutContent id={id!} />
    </section>
  );
}
