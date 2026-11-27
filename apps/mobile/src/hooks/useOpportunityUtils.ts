import { useApi } from "../lib/api";
import { useEffect, useState } from "react";
import type { OpportunityListResponse } from "@radar/contracts";

type Api = ReturnType<typeof useApi>;
type Jobs = {
  internships: OpportunityListResponse;
  research: OpportunityListResponse;
  volunteer: OpportunityListResponse;
  newGrad: OpportunityListResponse;
};
type Events = {
  hackathon: OpportunityListResponse;
};
type Financials = {
  grant: OpportunityListResponse;
  fellowship: OpportunityListResponse;
  scholarship: OpportunityListResponse;
};
export function useJobs(buttonState: string) {
  const api = useApi();
  const [jData, setData] = useState<Jobs | null>(null);
  const [jLoading, setLoading] = useState(false);
  const [jError, setError] = useState<Error | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [internships, research, volunteer, newGrad] = await Promise.all([
          api.opportunities.list(
            { limit: undefined, category: "internship" },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "research" },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "volunteer" },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "new-grad" },
            { signal },
          ),
        ]);
        if (!signal.aborted) {
          setData({ internships, research, volunteer, newGrad });
        }
      } catch (err) {
        if (!signal.aborted) {
          setError(err instanceof Error ? err : new Error(String(err)));
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [buttonState]);

  return { jData, jLoading, jError };
}

export function useEvents(buttonState: string) {
  const api = useApi();
  const [evData, setData] = useState<Events | null>(null);
  const [evLoading, setLoading] = useState(false);
  const [evError, setError] = useState<Error | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [hackathon] = await Promise.all([
          api.opportunities.list(
            { limit: undefined, category: "hackathon" },
            { signal },
          ),
        ]);
        if (!signal.aborted) {
          setData({ hackathon });
        }
      } catch (err) {
        if (!signal.aborted) {
          setError(err instanceof Error ? err : new Error(String(err)));
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [buttonState]);

  return { evData, evLoading, evError };
}

export function useFinancials(buttonState: string) {
  const api = useApi();
  const [fiData, setData] = useState<Financials | null>(null);
  const [fiLoading, setLoading] = useState(false);
  const [fiError, setError] = useState<Error | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [grant, fellowship, scholarship] = await Promise.all([
          api.opportunities.list({ limit: 20, category: "grant" }, { signal }),
          api.opportunities.list(
            { limit: undefined, category: "fellowship" },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "scholarship" },
            { signal },
          ),
        ]);
        if (!signal.aborted) {
          setData({ grant, fellowship, scholarship });
        }
      } catch (err) {
        if (!signal.aborted) {
          setError(err instanceof Error ? err : new Error(String(err)));
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [buttonState]);

  return { fiData, fiLoading, fiError };
}

export function loadSavedOpps() {
  const api = useApi();
  const [savedData, setSavedData] = useState<OpportunityListResponse | null>(
    null,
  );
  const [savedError, setSavedError] = useState<Error | null>(null);
  const [savedLoading, setSavedLoading] = useState(false);
}
