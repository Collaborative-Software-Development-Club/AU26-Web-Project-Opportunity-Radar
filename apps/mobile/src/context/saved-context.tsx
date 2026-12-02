import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useRef,
} from "react";
import { Alert } from "react-native";
import { useApi } from "../lib/api";

// The state and action available to screens and components inside the provider.
type SavedOpportunitiesContextType = {
  savedOpportunities: string[];
  savingIds: ReadonlySet<string>;
  savedIdsLoading: boolean;
  toggleOpportunity: (id: string) => Promise<void>;
};

// Starts undefined so the consumer hook can detect a missing provider.
const SavedOpportunitiesContext = createContext<
  SavedOpportunitiesContextType | undefined
>(undefined);

// Owns bookmark state for the screens and components passed in as children.
export function SavedOpportunitiesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const api = useApi(); // Authenticated API client for the current user.
  // IDs the server has confirmed are bookmarked.
  const [savedOpportunities, setSavedOpportunities] = useState<string[]>([]);
  // True while fetching the saved IDs. Bookmark buttons wait for this load.
  const [savedIdsLoading, setSavedIdsLoading] = useState(true);
  // A failed load makes the next bookmark tap offer a reload.
  const [savedIdsError, setSavedIdsError] = useState(false);
  // Incrementing this counter reruns the loading effect when the user taps Reload.
  const [loadAttempt, setLoadAttempt] = useState(0);
  // A ref tracks in-flight IDs immediately, so two taps before a render can't
  // start two requests for the same opportunity.
  const pendingIds = useRef(new Set<string>());
  // A new copy in state triggers a render so buttons reflect which IDs are busy.
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());

  // Load on mount, when the API client changes, or when the user retries.
  useEffect(() => {
    // Pass the signal to the request and abort it when this effect is cleaned up.
    const controller = new AbortController();
    const { signal } = controller;

    setSavedIdsLoading(true);
    setSavedIdsError(false);

    async function loadSavedIds() {
      try {
        // The response data is an array of saved opportunity IDs.
        const { data } = await api.saved.ids({ signal });
        // An old request can finish after cleanup. Only use active results.
        if (!signal.aborted) setSavedOpportunities(data);
      } catch {
        if (!signal.aborted) setSavedIdsError(true);
      } finally {
        if (!signal.aborted) setSavedIdsLoading(false);
      }
    }

    void loadSavedIds();
    return () => controller.abort();
  }, [api, loadAttempt]);

  const toggleOpportunity = async (id: string) => {
    // Wait for the initial list and allow one write at a time per ID.
    if (savedIdsLoading || pendingIds.current.has(id)) return;
    if (savedIdsError) {
      Alert.alert("Couldn't load bookmarks", "Reload your bookmarks before making changes.", [
        { text: "Cancel", style: "cancel" },
        { text: "Reload", onPress: () => setLoadAttempt((attempt) => attempt + 1) },
      ]);
      return;
    }

    // Capture the current status to choose whether to save or remove this ID.
    const wasSaved = savedOpportunities.includes(id);
    pendingIds.current.add(id);
    setSavingIds(new Set(pendingIds.current));
    try {
      if (wasSaved) {
        await api.saved.remove(id);
      } else {
        await api.saved.save(id);
      }
      // Update after the server confirms the request. React passes the latest
      // list as prev, which can include changes for other IDs made while awaiting.
      setSavedOpportunities((prev) =>
        wasSaved ? prev.filter((item) => item !== id) : [...prev, id],
      );
    } catch {
      Alert.alert("Couldn't update bookmark", "Please try again.");
    } finally {
      // On success or failure, clear the lock and let the button be pressed again.
      pendingIds.current.delete(id);
      setSavingIds(new Set(pendingIds.current));
    }
  };

  return (
    <SavedOpportunitiesContext.Provider
      value={{ savedOpportunities, savingIds, savedIdsLoading, toggleOpportunity }}
    >
      {children}
    </SavedOpportunitiesContext.Provider>
  );
}

// Subscribe to the shared value so consumers render again when it changes.
export function useSavedOpportunities() {
  const context = useContext(SavedOpportunitiesContext);

  if (!context) {
    throw new Error("Missing SavedOpportunitiesProvider");
  }

  return context;
}

export function useOpportunityBookmark(id: string) {
  const { savedOpportunities, savingIds, savedIdsLoading, toggleOpportunity } =
    useSavedOpportunities();

  return {
    // Recalculate from the current context list on every render. This lets an
    // existing card show a filled bookmark as soon as its ID loads.
    saved: savedOpportunities.includes(id),
    // Other bookmark buttons can still work while this ID is being updated.
    disabled: savedIdsLoading || savingIds.has(id),
    // Bind the action to this ID for use as the button's onPress handler.
    toggle: () => void toggleOpportunity(id),
  };
}
