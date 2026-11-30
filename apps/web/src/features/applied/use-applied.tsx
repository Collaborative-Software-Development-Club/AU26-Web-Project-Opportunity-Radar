import { useAuth } from "@clerk/react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useApi } from "@/lib/api";
import { AppliedDialog } from "./components/applied-dialog";

type Pending = { id: string; title: string };

type Applied = {
  isApplied: (id: string) => boolean;
  setApplied: (id: string, applied: boolean) => void;
  askIfApplied: (opportunity: Pending) => void;
  version: number;
};

const AppliedContext = createContext<Applied | null>(null);

export function AppliedProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const { isSignedIn } = useAuth();
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<Pending | null>(null);
  const [version, setVersion] = useState(0);
  const queues = useRef(new Map<string, Promise<unknown>>());

  useEffect(() => {
    setIds(new Set());
    if (!isSignedIn) return;
    const controller = new AbortController();
    api.applied
      .ids({ signal: controller.signal })
      .then(({ data }) => setIds(new Set(data)))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.error(error);
      });
    return () => controller.abort();
  }, [api, isSignedIn]);

  const mark = (id: string, applied: boolean) =>
    setIds((previous) => {
      const next = new Set(previous);
      if (applied) next.add(id);
      else next.delete(id);
      return next;
    });

  const setApplied = (id: string, applied: boolean) => {
    if (!isSignedIn || ids.has(id) === applied) return;
    mark(id, applied);
    const request = (queues.current.get(id) ?? Promise.resolve())
      .then(() => (applied ? api.applied.add(id) : api.applied.remove(id)))
      .then(() => setVersion((count) => count + 1))
      .catch((error: unknown) => {
        console.error(error);
        mark(id, !applied);
      });
    queues.current.set(id, request);
  };

  const askIfApplied = (opportunity: Pending) => {
    if (isSignedIn && !ids.has(opportunity.id)) setPending(opportunity);
  };

  return (
    <AppliedContext.Provider
      value={{ isApplied: (id) => ids.has(id), setApplied, askIfApplied, version }}
    >
      {children}
      <AppliedDialog
        title={pending?.title}
        onAnswer={(applied) => {
          if (pending && applied) setApplied(pending.id, true);
          setPending(null);
        }}
      />
    </AppliedContext.Provider>
  );
}

export function useApplied() {
  const applied = useContext(AppliedContext);
  if (!applied) throw new Error("useApplied must be used inside AppliedProvider.");
  return applied;
}
