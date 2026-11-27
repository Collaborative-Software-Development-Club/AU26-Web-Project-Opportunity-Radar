import React from "react";
import { View, Text, ScrollView } from "react-native";
import Checkbox from "expo-checkbox";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type filterProps = {
  buttonState: string;
  filters: Record<string, Record<string, boolean>>;
  setFilters: React.Dispatch<
    React.SetStateAction<Record<string, Record<string, boolean>>>
  >;
};

const filterCats: Record<string, string[]>[] = [
  {
    categories: ["Internship", "Volunteer", "Research", "New Grad"],
    compensation: ["Paid"],
    workMode: ["Onsite", "Hybrid", "Remote"],
  },
  {
    categories: ["Grant", "Fellowship", "Scholarship"],
  },
  {
    categories: ["Career Fair", "Hackathon"],
  },
];

const globalCats: Record<string, string[]> = {
  educationLevels: ["High School", "Undergraduate", "Graduate"],
  fields: [
    "Computer Science",
    "Engineering",
    "Business",
    "Data Science",
    "Public Health",
  ],
};

const groupLabels: Record<string, string> = {
  categories: "Category",
  compensation: "Compensation",
  workMode: "Work mode",
  educationLevels: "Education Level",
  fields: "Fields",
};

function FilterModal({ buttonState, filters, setFilters }: filterProps) {
  const insets = useSafeAreaInsets();
  const index =
    buttonState === "Job/Work" ? 0 : buttonState === "Scholarships" ? 1 : 2;
  return (
    <View className="overflow-hidden rounded-2xl border border-[#dedcd5] bg-white">
      <View className="border-b border-[#dedcd5] bg-[#f5f2ec] px-5 py-4">
        <Text
          accessibilityRole="header"
          className="text-xl font-bold text-[#17201f]"
        >
          Filters
        </Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom }}>
        {Object.entries(filterCats[index]).map(
          ([group, options], groupIndex) => (
            <View
              key={group}
              className={`px-5 py-3 ${groupIndex > 0 ? "border-t border-[#dedcd5]" : ""}`}
            >
              <Text
                accessibilityRole="header"
                className="mb-1 text-base font-semibold text-[#17201f]"
              >
                {groupLabels[group] ?? group}
              </Text>
              {options.map((option) => (
                <View
                  key={option}
                  className="min-h-[44px] flex-row items-center justify-between gap-4 py-2"
                >
                  <Text className="flex-1 text-base text-[#17201f]">
                    {option}
                  </Text>
                  <Checkbox
                    accessibilityLabel={option}
                    color={filters[group]?.[option] ? "#17201f" : undefined}
                    style={{ width: 24, height: 24, borderRadius: 5 }}
                    hitSlop={10}
                    value={filters[group]?.[option] ?? false}
                    onValueChange={(value) =>
                      setFilters((previous) => ({
                        ...previous,
                        [group]: {
                          ...filters[group],
                          [option]: value,
                        },
                      }))
                    }
                  />
                </View>
              ))}
            </View>
          ),
        )}
        <View className={`px-5 border-t border-[#dedcd5]`}></View>
        {Object.entries(globalCats).map(([group, options], groupIndex) => (
          <View
            key={group}
            className={`px-5 py-3 ${groupIndex > 0 ? "border-t border-[#dedcd5]" : ""}`}
          >
            <Text
              accessibilityRole="header"
              className="mb-1 text-base font-semibold text-[#17201f]"
            >
              {groupLabels[group] ?? group}
            </Text>
            {options.map((option) => (
              <View
                key={option}
                className="min-h-[44px] flex-row items-center justify-between gap-4 py-2"
              >
                <Text className="flex-1 text-base text-[#17201f]">
                  {option}
                </Text>
                <Checkbox
                  accessibilityLabel={option}
                  color={filters[group]?.[option] ? "#17201f" : undefined}
                  style={{ width: 24, height: 24, borderRadius: 5 }}
                  hitSlop={10}
                  value={filters[group]?.[option] ?? false}
                  onValueChange={(value) =>
                    setFilters((previous) => ({
                      ...previous,
                      [group]: {
                        ...filters[group],
                        [option]: value,
                      },
                    }))
                  }
                />
              </View>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export default FilterModal;
