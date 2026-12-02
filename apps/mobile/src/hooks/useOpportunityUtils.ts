import { useApi } from "../lib/api";
import { useEffect, useState } from "react";
import { useSavedOpportunities } from "../context/saved-context";
import type {
  OpportunityListResponse,
  OpportunityView,
} from "@radar/contracts";
import type { SavedListResponse } from "@radar/contracts";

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
export function useJobs(buttonState: string, q: string) {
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
            { limit: undefined, category: "internship", q },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "research", q },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "volunteer", q },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "new-grad", q },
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
  }, [buttonState, q]);

  return { jData, jLoading, jError };
}

export function useEvents(buttonState: string, q: string) {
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
            { limit: undefined, category: "hackathon", q },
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
  }, [buttonState, q]);

  return { evData, evLoading, evError };
}

export function useFinancials(buttonState: string, q: string) {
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
          api.opportunities.list(
            { limit: undefined, category: "grant", q },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "fellowship", q },
            { signal },
          ),
          api.opportunities.list(
            { limit: undefined, category: "scholarship", q },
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
  }, [buttonState, q]);

  return { fiData, fiLoading, fiError };
}

export function useSavedOpps() {
  const api = useApi();
  const { savedOpportunities, savedIdsLoading } = useSavedOpportunities();
  const [savedData, setSavedData] = useState<SavedListResponse | null>(null);
  const [savedError, setSavedError] = useState<Error | null>(null);
  const [savedLoading, setSavedLoading] = useState(true);
  useEffect(() => {
    if (savedIdsLoading) return;

    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setSavedError(null);
      setSavedLoading(true);
      try {
        const opportunities = await api.saved.list(
          { limit: undefined, offset: undefined },
          { signal },
        );
        if (!signal.aborted) {
          setSavedData(opportunities);
        }
      } catch (err) {
        if (!signal.aborted) {
          setSavedError(err instanceof Error ? err : new Error(String(err)));
        }
      } finally {
        if (!signal.aborted) {
          setSavedLoading(false);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [api, savedIdsLoading, savedOpportunities]);
  return { savedData, savedError, savedLoading };
}
