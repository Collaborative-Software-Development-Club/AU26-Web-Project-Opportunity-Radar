import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useColorScheme } from "nativewind";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, StatusBar } from "react-native";

const storageKey = "opportunity-radar-appearance";
const AppearanceContext = createContext({
  dark: false,
  ready: false,
  setDark: (_dark: boolean) => {},
});

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const { colorScheme, setColorScheme } = useColorScheme();
  const applyStoredScheme = useRef(setColorScheme);
  const [ready, setReady] = useState(false);
  const writes = useRef(Promise.resolve());
  const dark = colorScheme === "dark";

  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const value = Platform.OS === "web"
          ? globalThis.localStorage?.getItem(storageKey)
          : await SecureStore.getItemAsync(storageKey);
        if (active && (value === "light" || value === "dark")) {
          applyStoredScheme.current(value);
        }
      } catch {
        // Use the current device appearance when storage is unavailable.
      } finally {
        if (active) setReady(true);
      }
    }
    void restore();
    return () => { active = false; };
  }, []);

  function setDark(enabled: boolean) {
    const value = enabled ? "dark" : "light";
    setColorScheme(value);
    writes.current = writes.current.then(async () => {
      if (Platform.OS === "web") {
        globalThis.localStorage?.setItem(storageKey, value);
      } else {
        await SecureStore.setItemAsync(storageKey, value);
      }
    }).catch(() => {
      // The chosen appearance still applies for the current session.
    });
  }

  return (
    <AppearanceContext.Provider value={{ dark, ready, setDark }}>
      <ThemeProvider value={dark ? DarkTheme : DefaultTheme}>
        <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
        {children}
      </ThemeProvider>
    </AppearanceContext.Provider>
  );
}

export function useAppAppearance() {
  return useContext(AppearanceContext);
}
