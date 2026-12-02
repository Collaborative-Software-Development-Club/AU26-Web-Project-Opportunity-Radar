import { useState } from "react";
import { Button, StyleSheet, Text, TextInput, View } from "react-native";
import { useSignIn } from "@clerk/expo";
import { Link } from "expo-router";
import { useAppAppearance } from "../../src/context/appearance-context";
import { GoogleButton } from "../../src/components/google-button";

export default function SignInScreen() {
  const { signIn, errors, fetchStatus } = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);

  const { dark } = useAppAppearance();
  const placeholder = dark ? "#b0c0ba" : "#66736d";
  const busy = fetchStatus === "fetching";

  const onSignIn = async () => {
    const { error } = await signIn.password({ identifier: email, password });
    if (error) return;

    if (signIn.status === "complete") {
      await signIn.finalize();
    } else if (
      signIn.status === "needs_client_trust" ||
      signIn.status === "needs_second_factor"
    ) {
      await signIn.mfa.sendEmailCode();
      setNeedsCode(true);
    }
  };

  const onVerify = async () => {
    const { error } = await signIn.mfa.verifyEmailCode({ code });
    if (error) return;
    if (signIn.status === "complete") await signIn.finalize();
  };

  if (needsCode) {
    return (
      <View style={styles.container} className="bg-canvas">
        <Text style={styles.title} className="text-ink">Check your email</Text>
        <TextInput
          style={styles.input}
          className="border-line bg-surface text-ink"
          keyboardAppearance={dark ? "dark" : "light"}
          placeholderTextColor={placeholder}
          value={code}
          onChangeText={setCode}
          placeholder="6-digit code"
          keyboardType="number-pad"
        />
        <Button title="Verify" onPress={onVerify} disabled={busy} />
      </View>
    );
  }

  return (
    <View style={styles.container} className="bg-canvas">
      <Text style={styles.title} className="text-ink">Sign in to your account</Text>
      <GoogleButton />
      <TextInput
        style={styles.input}
        className="border-line bg-surface text-ink"
        keyboardAppearance={dark ? "dark" : "light"}
        placeholderTextColor={placeholder}
        value={email}
        onChangeText={setEmail}
        placeholder="Email"
        autoCapitalize="none"
        keyboardType="email-address"
      />
      {errors.fields.identifier && (
        <Text className="text-red-700 dark:text-red-300">{errors.fields.identifier.message}</Text>
      )}
      <TextInput
        style={styles.input}
        className="border-line bg-surface text-ink"
        keyboardAppearance={dark ? "dark" : "light"}
        placeholderTextColor={placeholder}
        value={password}
        onChangeText={setPassword}
        placeholder="Password"
        secureTextEntry
      />
      {errors.fields.password && (
        <Text className="text-red-700 dark:text-red-300">{errors.fields.password.message}</Text>
      )}
      <Button title="Sign in" onPress={onSignIn} disabled={busy} />
      <Link className="text-accent" href="/sign-up">Don't have an account? Sign up</Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", padding: 28, gap: 12 },
  title: { fontSize: 28, fontWeight: "700" },
  input: { borderWidth: 1, borderRadius: 8, padding: 12 },
});
