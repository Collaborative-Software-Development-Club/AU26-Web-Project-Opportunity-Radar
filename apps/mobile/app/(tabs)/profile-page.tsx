import { useClerk } from "@clerk/expo";
import { useFonts, Lora_700Bold } from "@expo-google-fonts/lora";
import { Ionicons } from "@expo/vector-icons";
import type {
  LocationView,
  Lookups,
  UpdateUserProfileRequest,
  UserProfileView,
} from "@radar/contracts";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppAppearance } from "../../src/context/appearance-context";
import { useApi } from "../../src/lib/api";

function locationLabel(location: LocationView) {
  return [location.city, location.stateRegion, location.country].filter(Boolean).join(", ");
}

function ProfilePreferences({ profile }: { profile: UserProfileView }) {
  const { categories, fields, educationLevels, locations } = profile.preferences;
  const groups = [
    { label: "Opportunity types", values: categories.map(({ name }) => name) },
    { label: "Fields", values: fields.map(({ name }) => name) },
    { label: "Education levels", values: educationLevels.map(({ name }) => name) },
    { label: "Locations", values: locations.map(locationLabel) },
  ];

  return (
    <View className="gap-3">
      {groups.map(({ label, values }) => (
        <View key={label} className="gap-1">
          <Text className="font-semibold text-ink">{label}</Text>
          <Text className="text-muted">{values.join(", ") || "None selected"}</Text>
        </View>
      ))}
    </View>
  );
}

function PreferencePicker<Id extends string | number>({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: { id: Id; name: string }[];
  selected: Id[];
  onChange: (ids: Id[]) => void;
}) {
  const { dark } = useAppAppearance();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const matching = options.filter(({ name }) =>
    name.toLowerCase().includes(search),
  );
  const visible = [
    ...matching.filter(({ id }) => selected.includes(id)),
    ...matching.filter(({ id }) => !selected.includes(id)),
  ].slice(0, 24);

  return (
    <View className="gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        className="min-h-11 flex-row items-center justify-between rounded-xl bg-subtle px-3"
      >
        <Text className="font-semibold text-ink">{label}</Text>
        <Text className="text-muted">{selected.length} selected {open ? "−" : "+"}</Text>
      </Pressable>
      {open && (
        <>
          {options.length > 12 && (
            <TextInput
              accessibilityLabel={`Search ${label.toLowerCase()}`}
              placeholder="Search"
              placeholderTextColor={dark ? "#b0c0ba" : "#66736d"}
              keyboardAppearance={dark ? "dark" : "light"}
              value={query}
              onChangeText={setQuery}
              className="rounded-xl border border-line px-3 py-2 text-ink"
            />
          )}
          <View className="flex-row flex-wrap gap-2">
            {visible.map(({ id, name }) => {
              const active = selected.includes(id);
              return (
                <Pressable
                  key={id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: active }}
                  onPress={() => onChange(active ? selected.filter((value) => value !== id) : [...selected, id])}
                  className={`rounded-full border px-3 py-2 ${active ? "border-accent bg-subtle" : "border-line"}`}
                >
                  <Text className={active ? "font-semibold text-accent" : "text-ink"}>{name}</Text>
                </Pressable>
              );
            })}
          </View>
          {matching.length === 0 && <Text className="text-muted">No options found.</Text>}
          {matching.length > 24 && <Text className="text-muted">Search to see more options.</Text>}
        </>
      )}
    </View>
  );
}

function ProfileEditor({
  profile,
  onSave,
  onCancel,
}: {
  profile: UserProfileView;
  onSave: (updated: UserProfileView) => void;
  onCancel: () => void;
}) {
  const api = useApi();
  const { dark } = useAppAppearance();
  const [firstName, setFirstName] = useState(profile.firstName);
  const [lastName, setLastName] = useState(profile.lastName);
  const [preferences, setPreferences] = useState<UpdateUserProfileRequest>({});
  const [lookups, setLookups] = useState<Lookups>();
  const [lookupFailed, setLookupFailed] = useState(false);
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLookupFailed(false);
    void api.lookups.list({ signal }).then(({ data }) => {
      if (!signal.aborted) setLookups(data);
    }).catch(() => {
      if (!signal.aborted) setLookupFailed(true);
    });
    return () => controller.abort();
  }, [api, lookupAttempt]);

  const changes = { ...preferences };
  if (firstName.trim() !== profile.firstName) changes.firstName = firstName.trim();
  if (lastName.trim() !== profile.lastName) changes.lastName = lastName.trim();
  const canSave = !saving && Object.keys(changes).length > 0;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      onSave(await api.users.updateMe(changes));
    } catch {
      setSaveFailed(true);
      setSaving(false);
    }
  }

  const current = profile.preferences;
  return (
    <View className="gap-4">
      <View className="gap-1">
        <Text className="font-semibold text-ink">First name</Text>
        <TextInput
          accessibilityLabel="First name"
          autoCapitalize="words"
          autoComplete="given-name"
          className="rounded-xl border border-line px-3 py-2 text-ink"
          editable={!saving}
          keyboardAppearance={dark ? "dark" : "light"}
          maxLength={100}
          onChangeText={setFirstName}
          value={firstName}
        />
      </View>
      <View className="gap-1">
        <Text className="font-semibold text-ink">Last name</Text>
        <TextInput
          accessibilityLabel="Last name"
          autoCapitalize="words"
          autoComplete="family-name"
          className="rounded-xl border border-line px-3 py-2 text-ink"
          editable={!saving}
          keyboardAppearance={dark ? "dark" : "light"}
          maxLength={100}
          onChangeText={setLastName}
          value={lastName}
        />
      </View>
      {lookups ? (
        <View className={saving ? "gap-2 opacity-60" : "gap-2"} pointerEvents={saving ? "none" : "auto"}>
          <PreferencePicker
            label="Opportunity types"
            options={lookups.categories}
            selected={preferences.categoryIds ?? current.categories.map(({ id }) => id)}
            onChange={(categoryIds) => setPreferences((prev) => ({ ...prev, categoryIds }))}
          />
          <PreferencePicker
            label="Fields"
            options={lookups.fields}
            selected={preferences.fieldIds ?? current.fields.map(({ id }) => id)}
            onChange={(fieldIds) => setPreferences((prev) => ({ ...prev, fieldIds }))}
          />
          <PreferencePicker
            label="Education levels"
            options={lookups.educationLevels}
            selected={preferences.educationLevelIds ?? current.educationLevels.map(({ id }) => id)}
            onChange={(educationLevelIds) => setPreferences((prev) => ({ ...prev, educationLevelIds }))}
          />
          <PreferencePicker
            label="Locations"
            options={lookups.locations.map((location) => ({ id: location.id, name: locationLabel(location) }))}
            selected={preferences.locationIds ?? current.locations.map(({ id }) => id)}
            onChange={(locationIds) => setPreferences((prev) => ({ ...prev, locationIds }))}
          />
        </View>
      ) : lookupFailed ? (
        <Pressable accessibilityRole="button" onPress={() => setLookupAttempt((attempt) => attempt + 1)}>
          <Text className="text-accent">Couldn’t load preferences. Retry</Text>
        </Pressable>
      ) : (
        <Text className="text-muted">Loading preference options…</Text>
      )}
      {saveFailed && <Text accessibilityRole="alert" className="text-amber">Couldn’t save changes. Try again.</Text>}
      <View className="flex-row gap-2">
        <Pressable
          accessibilityRole="button"
          disabled={!canSave}
          onPress={() => void save()}
          className={`min-h-11 flex-1 items-center justify-center rounded-full bg-[#0c6865] px-4 ${canSave ? "" : "opacity-50"}`}
        >
          <Text className="font-semibold text-white">{saving ? "Saving…" : "Save changes"}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={onCancel}
          className="min-h-11 items-center justify-center rounded-full border border-line px-5"
        >
          <Text className="font-semibold text-ink">Cancel</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function Profile() {
  const api = useApi();
  const { signOut } = useClerk();
  const { dark, ready, setDark } = useAppAppearance();
  const [fontsLoaded] = useFonts({ Lora_700Bold });
  const [profile, setProfile] = useState<UserProfileView>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const accent = dark ? "#81d5c6" : "#137b77";

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoadFailed(false);
    void api.users.me({ signal }).then((data) => {
      if (!signal.aborted) setProfile(data);
    }).catch(() => {
      if (!signal.aborted) setLoadFailed(true);
    });
    return () => controller.abort();
  }, [api, loadAttempt]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutFailed(false);
    try {
      await signOut();
    } catch {
      setSignOutFailed(true);
      setSigningOut(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerClassName="gap-4 px-[10px] pb-6 pt-[10px]"
        keyboardShouldPersistTaps="handled"
      >
        <Text
          accessibilityRole="header"
          className={`text-[24px] leading-[30px] text-ink ${fontsLoaded ? "font-lora-bold" : "font-bold"}`}
        >
          Profile
        </Text>

        <View className="gap-4 rounded-2xl border border-line bg-surface p-4">
          {profile ? (
            <>
              <View className="flex-row items-center gap-3">
                <View className="h-12 w-12 items-center justify-center rounded-xl bg-subtle">
                  <Ionicons name="person-outline" size={24} color={accent} />
                </View>
                <View className="flex-1 gap-1">
                  <Text className="text-lg font-semibold text-ink">
                    {[profile.firstName, profile.lastName].filter(Boolean).join(" ") || "Your account"}
                  </Text>
                  <Text className="text-muted">{profile.email}</Text>
                </View>
              </View>
              {editing ? (
                <ProfileEditor
                  profile={profile}
                  onCancel={() => setEditing(false)}
                  onSave={(updated) => {
                    setProfile(updated);
                    setEditing(false);
                    setSaved(true);
                  }}
                />
              ) : (
                <>
                  <View className="gap-3 border-t border-line pt-4">
                    <Text accessibilityRole="header" className="text-lg font-semibold text-ink">Preferences</Text>
                    <ProfilePreferences profile={profile} />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-11 items-center justify-center rounded-full border border-line"
                    onPress={() => { setSaved(false); setEditing(true); }}
                  >
                    <Text className="font-semibold text-accent">Edit profile</Text>
                  </Pressable>
                  {saved && <Text accessibilityLiveRegion="polite" className="text-accent">Profile saved.</Text>}
                </>
              )}
            </>
          ) : loadFailed ? (
            <View className="gap-2">
              <Text accessibilityRole="alert" className="font-semibold text-ink">Couldn’t load your profile.</Text>
              <Pressable accessibilityRole="button" onPress={() => setLoadAttempt((attempt) => attempt + 1)}>
                <Text className="text-accent">Try again</Text>
              </Pressable>
            </View>
          ) : (
            <ActivityIndicator accessibilityLabel="Loading profile" color={accent} />
          )}
        </View>

        <View className="flex-row items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
          <Ionicons name="moon-outline" size={22} color={accent} />
          <Text className="flex-1 font-semibold text-ink">Dark mode</Text>
          <Switch accessibilityLabel="Dark mode" disabled={!ready} onValueChange={setDark} value={dark} />
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={signingOut}
          onPress={() => void handleSignOut()}
          className="min-h-11 items-center justify-center rounded-full border border-line bg-surface"
        >
          <Text className="font-semibold text-ink">{signingOut ? "Signing out…" : "Sign out"}</Text>
        </Pressable>
        {signOutFailed && <Text accessibilityRole="alert" className="text-amber">Couldn’t sign out. Try again.</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}
