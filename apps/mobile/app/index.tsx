import { useAuth } from "@clerk/expo";
import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useAppAppearance } from "../src/context/appearance-context";

export default function Home() {
  const { isLoaded, isSignedIn } = useAuth();
  const { dark } = useAppAppearance();
  if (!isLoaded) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator
          size="small"
          color={dark ? "#81d5c6" : "#173b31"}
          accessibilityLabel="Loading"
        />
      </View>
    );
  }

  return isSignedIn ? (
    <Redirect href="/discovery-page" />
  ) : (
    <Redirect href="/sign-in" />
  );
}
