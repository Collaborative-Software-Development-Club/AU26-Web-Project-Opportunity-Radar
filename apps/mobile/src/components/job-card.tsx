//internship, research, volunteer
//category, org, job title, [compensation, field, student level, other fields], deadline
import { View, Text, ScrollView, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Link } from "expo-router";
import { OpportunityView } from "@radar/contracts";
import { categoryColors, fieldColors, eduLvlColors } from "../../assets/colors";

const JobCard = ({
  opportunity,
  setSelectedOpportunity,
}: {
  opportunity: OpportunityView;
  setSelectedOpportunity: React.Dispatch<
    React.SetStateAction<OpportunityView | null>
  >;
}) => {
  const [saved, setSaved] = useState(false);
  return (
    <View className="mt-3 min-h-[194px] gap-[10px] rounded-2xl border border-[#dedcd5] bg-white p-4 shadow-[0px_5px_18px_0px_rgba(28,41,36,0.1)]">
      <View className="h-10 flex-row items-center gap-[10px]">
        <View className="h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-[#4f9e9c]">
          <Text className="text-[21px] font-semibold leading-[25px] text-white">
            ✦
          </Text>
        </View>
        <Text className="flex-1 text-[10px] font-semibold leading-3 text-[#66736d]">
          {opportunity.organization?.name ?? ""}
        </Text>
        <Pressable
          className="h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f6f4]"
          onPress={() => setSaved(!saved)}
        >
          <Ionicons
            name={saved ? "bookmark" : "bookmark-outline"}
            size={18}
            color="#137b77"
          />
        </Pressable>
      </View>
      <Text className="font-lora-bold text-[18px] leading-[23px] text-[#182a27]">
        {opportunity.title}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="h-6 grow-0"
        contentContainerClassName="items-start gap-[6px]"
      >
        {opportunity.categories.map((value, index) => (
          <Text
            key={value.id}
            className={
              "self-start rounded-xl px-[9px] py-[6px] text-[10px] font-semibold leading-3"
            }
            style={{
              backgroundColor: categoryColors[index].bg,
              color: categoryColors[index].text,
            }}
          >
            {value.name}
          </Text>
        ))}

        <Text className="self-start rounded-xl bg-[#e0f3ec] px-[9px] py-[6px] text-[10px] font-semibold leading-3 text-[#13755f]">
          {opportunity.compensation?.isPaid
            ? opportunity.compensation?.rawText
            : "Unpaid"}
        </Text>

        {opportunity.workMode && (
          <Text className="self-start rounded-xl bg-[#e4f2f5] px-[9px] py-[6px] text-[10px] font-semibold leading-3 text-[#326c7d]">
            {opportunity.workMode}
          </Text>
        )}

        {opportunity.educationLevels.map((value, index) => (
          <Text
            key={value.id}
            className={
              "self-start rounded-xl px-[9px] py-[6px] text-[10px] font-semibold leading-3"
            }
            style={{
              backgroundColor: eduLvlColors[index].bg,
              color: eduLvlColors[index].text,
            }}
          >
            {value.name}
          </Text>
        ))}
        {opportunity.fields.map((value, index) => (
          <Text
            key={value.id}
            className={
              "self-start rounded-xl px-[9px] py-[6px] text-[10px] font-semibold leading-3"
            }
            style={{
              backgroundColor: fieldColors[index].bg,
              color: fieldColors[index].text,
            }}
          >
            {value.name}
          </Text>
        ))}
      </ScrollView>
      <View className="h-px bg-[#eaece8]" />
      <View className="h-8 flex-row items-center justify-between">
        <View className="gap-[2px]">
          <Text className="text-[9px] font-semibold uppercase leading-[11px] text-[#79817d]">
            Application deadline
          </Text>
          <Text className="text-[12px] font-semibold leading-[15px] text-[#344440]">
            {opportunity.applicationDeadline
              ? new Date(opportunity.applicationDeadline).toLocaleDateString()
              : "No deadline"}
          </Text>
        </View>
        <Pressable
          className="shrink-0 flex-row items-center gap-1"
          onPress={() => setSelectedOpportunity(opportunity)}
        >
          <Text className="text-[11px] font-semibold leading-[15px] text-[#137b77]">
            View details
          </Text>

          <Ionicons name={"arrow-forward"} size={15} color="#137b77" />
        </Pressable>
      </View>
    </View>
  );
};

export default JobCard;
