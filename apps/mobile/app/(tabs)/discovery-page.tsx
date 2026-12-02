import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  ScrollView,
  Modal,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import React, { useState, useEffect } from "react";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useFonts, Lora_700Bold } from "@expo-google-fonts/lora";
import PillButton from "../../src/components/pill-button";
import {
  useJobs,
  useEvents,
  useFinancials,
} from "../../src/hooks/useOpportunityUtils";
import JobCard from "../../src/components/job-card";
import EventCard from "../../src/components/event-card";
import FinancialCard from "../../src/components/financial-card";
import { buttonColors } from "../../assets/colors";
import FilterModal from "../../src/components/filter-modal";
import { OpportunityView } from "@radar/contracts";
import JobDisplay from "../../src/components/job-display";
import EventDisplay from "../../src/components/event-display";
import FinancialDisplay from "../../src/components/financial-display";
import { useAppAppearance } from "../../src/context/appearance-context";

const pillItems = [
  { cat: "Job/Work", icon: "briefcase-outline" },
  { cat: "Events", icon: "calendar-outline" },
  { cat: "Scholarships", icon: "wallet-outline" },
] as const;

const Discovery = () => {
  const { dark } = useAppAppearance();
  const searchTint = dark ? "#b0c0ba" : "#85857d";
  const insets = useSafeAreaInsets();
  const [buttonState, setButtonState] = useState("Job/Work");
  const [searchState, setSearchState] = useState("");
  const [query, setQuery] = useState("");
  const [filterState, setFilterState] = useState(false);
  const [filters, setFilters] = useState<
    Record<string, Record<string, boolean>>
  >({});
  const [selectedOpportunity, setSelectedOpportunity] =
    useState<OpportunityView | null>(null);
  const SelectedDisplay =
    buttonState === "Job/Work"
      ? JobDisplay
      : buttonState === "Events"
        ? EventDisplay
        : FinancialDisplay;
  const [fontsLoaded] = useFonts({ Lora_700Bold });
  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchState.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchState]);
  const { jData, jLoading, jError } = useJobs(buttonState, query);
  const { evData, evLoading, evError } = useEvents(buttonState, query);
  const { fiData, fiLoading, fiError } = useFinancials(buttonState, query);

  const isJobsTab = buttonState === "Job/Work";

  const selectTab = (tab: string) => {
    if (tab !== buttonState) {
      setFilters((previous) => ({ ...previous, categories: {} }));
    }
    setButtonState(tab);
  };

  const opportunities = isJobsTab
    ? [
        ...(jData?.internships.data ?? []),
        ...(jData?.research.data ?? []),
        ...(jData?.volunteer.data ?? []),
        ...(jData?.newGrad.data ?? []),
      ]
    : buttonState === "Events"
      ? (evData?.hackathon.data ?? [])
      : [
          ...(fiData?.fellowship.data ?? []),
          ...(fiData?.grant.data ?? []),
          ...(fiData?.scholarship.data ?? []),
        ];

  const selectedOptions = (group: string) =>
    Object.keys(filters[group] ?? {}).filter(
      (option) => filters[group]?.[option],
    );

  const categories = selectedOptions("categories");
  const educationLevels = selectedOptions("educationLevels");
  const fields = selectedOptions("fields");
  const workModes = isJobsTab
    ? selectedOptions("workMode").map((option) => option.toLowerCase())
    : [];
  const paidOnly = isJobsTab && filters.compensation?.Paid === true;

  const visibleResults = opportunities.filter(
    (opportunity) =>
      (categories.length === 0 ||
        opportunity.categories.some(({ name }) => categories.includes(name))) &&
      (educationLevels.length === 0 ||
        opportunity.educationLevels.some(({ name }) =>
          educationLevels.includes(name),
        )) &&
      (fields.length === 0 ||
        opportunity.fields.some(({ name }) => fields.includes(name))) &&
      (workModes.length === 0 ||
        (opportunity.workMode !== null &&
          workModes.includes(opportunity.workMode))) &&
      (!paidOnly || opportunity.compensation?.isPaid === true),
  );

  const loading =
    buttonState === "Job/Work"
      ? jLoading
      : buttonState === "Events"
        ? evLoading
        : buttonState === "Scholarships"
          ? fiLoading
          : false;
  const error =
    buttonState === "Job/Work"
      ? jError
      : buttonState === "Events"
        ? evError
        : buttonState === "Scholarships"
          ? fiError
          : null;

  return (
    <>
      <SafeAreaView
        className="flex-1 bg-canvas"
        edges={["top", "left", "right"]}
      >
        <View className="bg-canvas px-[10px] pb-[6px] pt-[10px]">
          <Modal
            visible={filterState}
            transparent
            animationType="slide"
            onRequestClose={() => setFilterState(false)}
          >
            <View className="flex-1 justify-end">
              <Pressable
                className="absolute inset-0"
                accessibilityRole="button"
                accessibilityLabel="Close filters"
                onPress={() => setFilterState(false)}
              />
              <View
                className="max-h-[85%] px-3 pb-6"
                style={{ paddingBottom: insets.bottom }}
              >
                <FilterModal
                  buttonState={buttonState}
                  filters={filters}
                  setFilters={setFilters}
                />
              </View>
            </View>
          </Modal>

          {selectedOpportunity && (
            <SelectedDisplay
              opportunity={selectedOpportunity}
              onClose={() => setSelectedOpportunity(null)}
            />
          )}

          <Text
            className={`mb-[6px] text-[24px] leading-[30px] text-ink ${fontsLoaded ? "font-lora-bold" : "font-serif font-bold"}`}
          >
            Find Opportunities
          </Text>
          <View className="h-9 flex-row items-center gap-2 rounded-[5px] border border-line bg-surface px-[10px]">
            <Ionicons name={"search"} size={22} color={searchTint} />
            <TextInput
              keyboardAppearance={dark ? "dark" : "light"}
              value={searchState}
              onChangeText={setSearchState}
              maxLength={200}
              placeholder="Search"
              placeholderTextColor={searchTint}
              className="h-full flex-1 py-0 text-[17px] leading-[22px] text-ink"
            />
            <Ionicons name="mic-outline" size={21} color={searchTint} />
          </View>
        </View>
        <View className="h-[50px] flex-row items-center justify-center gap-[3px] border border-line bg-subtle px-[5px]">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="flex-1"
            contentContainerStyle={{ alignItems: "center", gap: 6 }}
          >
            <Pressable
              className="h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-[#17201f]"
              disabled={buttonState ? false : true}
              onPress={() => setFilterState(!filterState)}
            >
              <Ionicons name={"options"} size={24} color="white" />
            </Pressable>
            {pillItems.map((item, index) => (
              <PillButton
                cat={item.cat}
                icon={item.icon}
                index={index}
                buttonState={buttonState}
                setButtonState={selectTab}
                key={index}
              />
            ))}
          </ScrollView>
        </View>
        <View className="flex-1 bg-canvas h-full">
          <FlatList
            ListHeaderComponent={
              <Text className="h-5 text-[14px] font-medium leading-5 tracking-[0.1px] text-ink">
                Results
              </Text>
            }
            className={"flex-1 h-full"}
            contentContainerClassName="px-[10px] pb-4"
            data={visibleResults}
            renderItem={({ item }) =>
              buttonState === "Job/Work" ? (
                <JobCard
                  opportunity={item}
                  setSelectedOpportunity={setSelectedOpportunity}
                />
              ) : buttonState === "Events" ? (
                <EventCard
                  opportunity={item}
                  setSelectedOpportunity={setSelectedOpportunity}
                />
              ) : (
                <FinancialCard
                  opportunity={item}
                  setSelectedOpportunity={setSelectedOpportunity}
                />
              )
            }
            keyExtractor={(item) => item.id.toString()}
            ListEmptyComponent={
              <View className="mt-6 items-center rounded-2xl border border-line bg-surface px-6 py-10">
                <View
                  className="mb-5 h-16 w-16 items-center justify-center rounded-full"
                  style={{
                    backgroundColor:
                      buttonState === "Job/Work"
                        ? buttonColors[0].unpressed
                        : buttonState === "Events"
                          ? buttonColors[1].unpressed
                          : buttonColors[2].unpressed,
                  }}
                >
                  <Ionicons
                    name="compass-outline"
                    size={32}
                    color={
                      buttonState === "Job/Work"
                        ? buttonColors[0].pressed
                        : buttonState === "Events"
                          ? buttonColors[1].pressed
                          : buttonColors[2].pressed
                    }
                  />
                </View>
                <Text
                  className={`text-center text-[20px] leading-7 text-ink ${fontsLoaded ? "font-lora-bold" : "font-serif font-bold"}`}
                >
                  {loading
                    ? "Loading opportunities…"
                    : error
                      ? "Couldn't load opportunities"
                      : buttonState
                        ? "No opportunities found"
                        : "Find your next opportunity"}
                </Text>
                <Text className="mt-3 max-w-[280px] text-center text-[14px] leading-[22px] text-muted">
                  {loading
                    ? "Fetching the latest results."
                    : error
                      ? error.message
                      : buttonState
                        ? "There are no matching opportunities available right now."
                        : "Choose Job/Work, Event, or Financial aid above to start exploring."}
                </Text>
              </View>
            }
          />
        </View>
      </SafeAreaView>
    </>
  );
};

export default Discovery;
