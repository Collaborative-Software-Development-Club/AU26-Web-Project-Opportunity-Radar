import { View, Text } from "react-native";
import React from "react";
import { SafeAreaView } from "react-native-safe-area-context";

const Notifications = () => {
  return (
    <SafeAreaView edges={["top", "left", "right"]}>
      <Text>Saved</Text>
    </SafeAreaView>
  );
};

export default Notifications;
