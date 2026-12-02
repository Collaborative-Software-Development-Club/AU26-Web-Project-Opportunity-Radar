//grant, fellowship, scholarship
import { View, Text, ScrollView, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Dispatch, SetStateAction } from "react";
import { OpportunityView } from "@radar/contracts";
import { useAppAppearance } from "../context/appearance-context";
import { useOpportunityBookmark } from "../context/saved-context";

const FinancialCard = ({
  opportunity,
  setSelectedOpportunity,
}: {
  opportunity: OpportunityView;
  setSelectedOpportunity: Dispatch<SetStateAction<OpportunityView | null>>;
}) => {
  const { dark } = useAppAppearance();
  const { saved, disabled, toggle } = useOpportunityBookmark(opportunity.id);

  return (
    <View className="mt-3 min-h-[194px] gap-[10px] rounded-2xl border border-line bg-surface p-4 shadow-[0px_5px_18px_0px_rgba(28,41,36,0.1)]">
      <View className="h-10 flex-row items-center gap-[10px]">
        <View className="h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-[#d99a60]">
          <Text className="text-[21px] font-semibold leading-[25px] text-white">
            ✦
          </Text>
        </View>
        <Text className="flex-1 text-[10px] font-semibold leading-3 text-muted">
          {opportunity.categories[0].name}
        </Text>
        <Pressable
          className="h-9 w-9 shrink-0 items-center justify-center rounded-full bg-subtle"
          accessibilityRole="button"
          accessibilityLabel={saved ? "Remove bookmark" : "Save opportunity"}
          accessibilityState={{ selected: saved, disabled }}
          disabled={disabled}
          onPress={toggle}
        >
          <Ionicons
            name={saved ? "bookmark" : "bookmark-outline"}
            size={18}
            color={dark ? "#f3b476" : "#c87526"}
          />
        </Pressable>
      </View>
      <Text className="font-lora-bold text-[18px] leading-[23px] text-ink">
        {opportunity.title}
      </Text>
      <View className="h-px bg-line" />
      <View className="h-8 flex-row items-center justify-between">
        <View className="gap-[2px]">
          <Text className="text-[9px] font-semibold uppercase leading-[11px] text-muted">
            Application deadline
          </Text>
          <Text className="text-[12px] font-semibold leading-[15px] text-ink">
            {opportunity.applicationDeadline
              ? new Date(opportunity.applicationDeadline).toLocaleDateString()
              : "No deadline"}
          </Text>
        </View>
        <Pressable
          className="shrink-0 flex-row items-center gap-1"
          onPress={() => setSelectedOpportunity(opportunity)}
        >
          <Text className="text-[11px] font-semibold leading-[15px] text-amber">
            View details
          </Text>
          <Ionicons name={"arrow-forward"} size={15} color={dark ? "#f3b476" : "#c87526"} />
        </Pressable>
      </View>
    </View>
  );
};

export default FinancialCard;
