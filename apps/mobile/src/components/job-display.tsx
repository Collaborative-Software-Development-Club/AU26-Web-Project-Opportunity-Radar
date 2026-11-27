import { Ionicons } from "@expo/vector-icons";
import type { OpportunityView } from "@radar/contracts";
import {
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { buttonColors, categoryColors } from "../../assets/colors";
import { useState } from "react";

export type OpportunityDisplayProps = {
  opportunity: OpportunityView;
  onClose: () => void;
};

const displayStyles = {
  job: {
    label: "job",
    badge: "#4f9e9c",
    accent: "#137b77",
    button: buttonColors[0].pressed,
    icon: "briefcase-outline",
  },
  event: {
    label: "event",
    badge: "#9b83ba",
    accent: "#7958a8",
    button: buttonColors[1].pressed,
    icon: "calendar-outline",
  },
  financial: {
    label: "funding",
    badge: "#d99a60",
    accent: "#c87526",
    button: buttonColors[2].pressed,
    icon: "wallet-outline",
  },
} as const;

export default function JobDisplay(props: OpportunityDisplayProps) {
  return <OpportunityDisplay {...props} kind="job" />;
}

export function OpportunityDisplay({
  opportunity,
  onClose,
  kind,
}: OpportunityDisplayProps & { kind: keyof typeof displayStyles }) {
  const appearance = displayStyles[kind];
  const isJob = kind === "job";
  const [saved, onToggleSaved] = useState(false);
  const insets = useSafeAreaInsets();
  const { organization, compensation } = opportunity;
  const location = opportunity.locations[0];
  const locationLabel = location
    ? [location.city, location.stateRegion, location.country]
        .filter(Boolean)
        .join(", ")
    : null;
  const deadline = opportunity.applicationDeadline
    ? new Date(opportunity.applicationDeadline)
    : null;
  const deadlineDate =
    deadline && !Number.isNaN(deadline.getTime())
      ? deadline.toLocaleDateString()
      : null;
  const deadlineName =
    kind === "event" ? "Registration deadline" : "Application deadline";
  const deadlineLabel = isJob
    ? deadlineDate && `Due ${deadlineDate}`
    : deadlineDate
      ? `${deadlineName}: ${deadlineDate}`
      : "No deadline";
  const eligibility = opportunity.educationLevels
    .map(({ name }) => name)
    .join(", ");
  const compensationLabel =
    compensation?.rawText ||
    (compensation?.isPaid === true
      ? "Paid"
      : compensation?.isPaid === false
        ? "Unpaid"
        : null);
  const description = opportunity.description || opportunity.summary;
  const jobMetadata = [
    { icon: "location-outline", label: locationLabel },
    { icon: "calendar-outline", label: deadlineLabel },
    { icon: "people-outline", label: eligibility },
  ] as const;
  const metadata = isJob
    ? jobMetadata
    : ([{ icon: "calendar-outline", label: deadlineLabel }] as const);
  const categories = isJob
    ? opportunity.categories
    : opportunity.categories.slice(0, 1);
  const headerLabel = isJob ? organization?.name : categories[0]?.name;

  async function visitWebsite() {
    try {
      const url = opportunity.applicationUrl || opportunity.sourceUrl;
      if (!/^https?:\/\//i.test(url)) throw new Error("Invalid website URL");
      await Linking.openURL(url);
    } catch {
      Alert.alert("Couldn’t open website", "Please try again later.");
    }
  }

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View
        className="flex-1 justify-end"
        style={{ paddingTop: insets.top + 12 }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Close ${appearance.label} details`}
          className="absolute inset-0"
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          className="max-h-full overflow-hidden rounded-t-[20px] bg-[#f5f2ec]"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Close ${appearance.label} details`}
            className="items-center pb-2 pt-3"
            onPress={onClose}
          >
            <View className="h-1 w-10 rounded-full bg-[#c8c7c1]" />
          </Pressable>

          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom }}>
            <View className="gap-3 border-b border-[#dedcd5] px-5 pb-4 pt-2">
              {headerLabel && (
                <View className="flex-row items-center gap-3">
                  <View
                    className="h-12 w-12 items-center justify-center overflow-hidden rounded-xl"
                    style={{ backgroundColor: appearance.badge }}
                  >
                    {isJob && organization?.logoUrl ? (
                      <Image
                        source={{ uri: organization.logoUrl }}
                        className="h-full w-full"
                        resizeMode="contain"
                      />
                    ) : (
                      <Ionicons
                        name={appearance.icon}
                        size={22}
                        color="white"
                      />
                    )}
                  </View>
                  <Text className="flex-1 text-[13px] font-semibold text-[#17201f]">
                    {headerLabel}
                  </Text>
                </View>
              )}

              <Text
                accessibilityRole="header"
                className="font-lora-bold text-[22px] leading-7 text-[#182a27]"
              >
                {opportunity.title}
              </Text>

              <View className="flex-row flex-wrap gap-2">
                {categories.map(({ id, name }, index) => {
                  const colors = categoryColors[index % categoryColors.length];
                  return (
                    <Text
                      key={id}
                      className="rounded-full px-3 py-1 text-[11px] font-semibold"
                      style={{ backgroundColor: colors.bg, color: colors.text }}
                    >
                      {name}
                    </Text>
                  );
                })}
                {isJob && compensationLabel && (
                  <Text className="rounded-full bg-[#e0f3ec] px-3 py-1 text-[11px] font-semibold text-[#13755f]">
                    {compensationLabel}
                  </Text>
                )}
              </View>

              <View className="flex-row flex-wrap gap-x-4 gap-y-2">
                {metadata.map(({ icon, label }) =>
                  label ? (
                    <View
                      key={icon}
                      className="max-w-full flex-row items-center gap-1"
                    >
                      <Ionicons name={icon} size={14} color="#66736d" />
                      <Text className="shrink text-[12px] text-[#66736d]">
                        {label}
                      </Text>
                    </View>
                  ) : null,
                )}
              </View>
            </View>

            {description && (
              <View className="gap-2 border-b border-[#dedcd5] px-5 py-4">
                <Text
                  accessibilityRole="header"
                  className="font-lora-bold text-[14px] text-[#17201f]"
                >
                  About this opportunity
                </Text>
                <Text className="text-[13px] leading-5 text-[#344440]">
                  {description}
                </Text>
              </View>
            )}

            <View className="gap-[10px] px-5 py-4">
              <Pressable
                accessibilityRole="link"
                className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-full px-4 active:opacity-70"
                style={{ backgroundColor: appearance.button }}
                onPress={() => void visitWebsite()}
              >
                <Ionicons name="open-outline" size={16} color="white" />
                <Text className="text-[14px] font-semibold text-white">
                  Visit Website
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: saved }}
                className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-full border border-[#dedcd5] bg-white px-4 active:opacity-70"
                onPress={() => onToggleSaved(!saved)}
              >
                <Ionicons
                  name={saved ? "bookmark" : "bookmark-outline"}
                  size={16}
                  color={appearance.accent}
                />
                <Text
                  className="text-[14px] font-semibold"
                  style={{ color: appearance.accent }}
                >
                  {saved ? "Saved for Later" : "Save for Later"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
