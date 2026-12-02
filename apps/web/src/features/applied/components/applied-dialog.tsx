import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function AppliedDialog({
  title,
  onAnswer,
}: {
  title?: string;
  onAnswer: (applied: boolean) => void;
}) {
  return (
    <Dialog open={title !== undefined} onOpenChange={(open) => !open && onAnswer(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-serif text-lg font-semibold text-brand">
            Did you apply?
          </DialogTitle>
          <DialogDescription>
            Let us know if you applied to {title} and we'll add it to the applied tracker on your
            profile.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onAnswer(false)}>
            Not yet
          </Button>
          <Button variant="brand" onClick={() => onAnswer(true)}>
            Yes, I applied
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
