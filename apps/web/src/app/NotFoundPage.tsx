import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <section>
      <h1 className="font-serif text-brand">Page not found</h1>
      <p className="text-muted-foreground">The page you’re looking for doesn’t exist.</p>
      <Button variant="brand" nativeButton={false} render={<Link to="/" />}>
        Back to home
      </Button>
    </section>
  );
}
