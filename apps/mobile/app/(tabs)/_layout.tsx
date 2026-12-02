import { ClerkProvider, useAuth } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { Redirect, Slot, Tabs } from "expo-router";
import { SignOutButton } from "../../src/components/sign-out-button";
import { ActivityIndicator, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useState, useContext, createContext } from "react";
import { SavedOpportunitiesProvider } from "../../src/context/saved-context";
import { useAppAppearance } from "../../src/context/appearance-context";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY!;

if (!publishableKey) {
  throw new Error("Add your Clerk Publishable Key to the .env file");
}

export default function TabsLayout() {
  const { isLoaded, isSignedIn } = useAuth();
  const { dark } = useAppAppearance();

  if (!isLoaded) {
    return (
      <View className="flex-1 justify-center bg-canvas">
        <ActivityIndicator size="large" color={dark ? "#81d5c6" : "#137b77"} />
      </View>
    );
  }

  if (!isSignedIn) return <Redirect href="/sign-in" />;

  return (
    <SavedOpportunitiesProvider>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: dark ? "#81d5c6" : "#137b77",
          tabBarInactiveTintColor: dark ? "#b0c0ba" : "#66736d",
          tabBarStyle: {
            backgroundColor: dark ? "#202a28" : "#ffffff",
            borderTopColor: dark ? "#394844" : "#dedcd5",
          },
        }}
      >
        <Tabs.Screen
          name="discovery-page"
          options={{
            title: "Search",
            tabBarLabel: "Search",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons
                name={focused ? "search-circle" : "search-circle-outline"}
                size={24}
                color={
                  typeof color === "number" ? undefined : (color ?? undefined)
                }
              />
            ),
          }}
        />
        <Tabs.Screen
          name="calendar"
          options={{
            title: "Calendar",
            tabBarLabel: "Calendar",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons
                name={focused ? "calendar-number" : "calendar-number-outline"}
                size={24}
                color={
                  typeof color === "number" ? undefined : (color ?? undefined)
                }
              />
            ),
          }}
        />

        <Tabs.Screen
          name="saved"
          options={{
            title: "Saved",
            tabBarLabel: "Saved",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons
                name={focused ? "save" : "save-outline"}
                size={24}
                color={
                  typeof color === "number" ? undefined : (color ?? undefined)
                }
              />
            ),
          }}
        />

        <Tabs.Screen
          name="profile-page"
          options={{
            title: "Profile",
            tabBarLabel: "Profile",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons
                name={focused ? "person" : "person-outline"}
                size={24}
                color={
                  typeof color === "number" ? undefined : (color ?? undefined)
                }
              />
            ),
          }}
        />
      </Tabs>
    </SavedOpportunitiesProvider>
  );
}
