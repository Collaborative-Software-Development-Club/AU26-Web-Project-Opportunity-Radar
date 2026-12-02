import { ActivityIndicator, View, Text, FlatList } from "react-native";
import { useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSavedOpps } from "../../src/hooks/useOpportunityUtils";
import JobCard from "../../src/components/job-card";
import EventCard from "../../src/components/event-card";
import FinancialCard from "../../src/components/financial-card";
import type { OpportunityView } from "@radar/contracts";
import { useFonts, Lora_700Bold } from "@expo-google-fonts/lora";
import { Ionicons } from "@expo/vector-icons";
import JobDisplay from "../../src/components/job-display";
import EventDisplay from "../../src/components/event-display";
import FinancialDisplay from "../../src/components/financial-display";
const jobCategories = new Set(["Internship", "Volunteer", "Research", "New Grad"]);
const eventCategories = new Set(["Career Fair", "Hackathon"]);

function getComponents(opportunity: OpportunityView) {
  const category = opportunity.categories[0]?.name ?? "";

  if (jobCategories.has(category)) {
    return { Card: JobCard, Display: JobDisplay };
  }
  if (eventCategories.has(category)) {
    return { Card: EventCard, Display: EventDisplay };
  }
  return { Card: FinancialCard, Display: FinancialDisplay };
}

export default function Saved() {
  const [fontsLoaded] = useFonts({ Lora_700Bold });
  const [selectedOpportunity, setSelectedOpportunity] =
    useState<OpportunityView | null>(null);
  const { savedData, savedError, savedLoading } = useSavedOpps();
  const SelectedDisplay =
    selectedOpportunity && getComponents(selectedOpportunity).Display;

  return (
    <SafeAreaView
      className="flex-1 bg-canvas"
      edges={["top", "left", "right"]}
    >
      <View className="px-[10px] pb-[6px] pt-[10px]">
        <Text
          accessibilityRole="header"
          className={`text-[24px] leading-[30px] text-ink ${fontsLoaded ? "font-lora-bold" : "font-serif font-bold"}`}
        >
          Saved Opportunities
        </Text>
      </View>
      <FlatList
        data={savedData?.data}
        className="flex-1"
        contentContainerClassName="px-[10px] pb-4"
        renderItem={({ item: { opportunity } }) => {
          const { Card } = getComponents(opportunity);
          return (
            <Card
              opportunity={opportunity}
              setSelectedOpportunity={setSelectedOpportunity}
            />
          );
        }}
        keyExtractor={(item) => item.opportunity.id.toString()}
        ListEmptyComponent={
          <View className="mt-6 items-center rounded-2xl border border-line bg-surface px-6 py-10">
            <View
              className="mb-5 h-16 w-16 items-center justify-center rounded-full"
              style={{ backgroundColor: "#e8f2ef" }}
            >
              {savedLoading ? (
                <ActivityIndicator
                  color="#356f60"
                  accessibilityLabel="Loading saved opportunities"
                />
              ) : (
                <Ionicons
                  name={savedError ? "alert-circle-outline" : "bookmark-outline"}
                  size={32}
                  color="#356f60"
                />
              )}
            </View>
            <Text
              className={`text-center text-[20px] leading-7 text-ink ${fontsLoaded ? "font-lora-bold" : "font-serif font-bold"}`}
            >
              {savedLoading
                ? "Loading saved opportunities"
                : savedError
                  ? "Couldn't load saved opportunities"
                  : "No saved opportunities yet"}
            </Text>
            {!savedLoading && (
              <Text className="mt-3 max-w-[280px] text-center text-[14px] leading-[22px] text-muted">
                {savedError
                  ? savedError.message
                  : "Opportunities you save from Search will appear here."}
              </Text>
            )}
          </View>
        }
      />
      {selectedOpportunity && SelectedDisplay && (
        <SelectedDisplay
          opportunity={selectedOpportunity}
          onClose={() => setSelectedOpportunity(null)}
        />
      )}
    </SafeAreaView>
  );
}
