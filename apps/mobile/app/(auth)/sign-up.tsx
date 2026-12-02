import { useSignUp } from "@clerk/expo";
import { Link } from "expo-router";
import { useState } from "react";
import { Button, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppAppearance } from "../../src/context/appearance-context";
import { GoogleButton } from "../../src/components/google-button";

export default function SignUpScreen() {
  const { signUp, errors, fetchStatus } = useSignUp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);

  const { dark } = useAppAppearance();
  const placeholder = dark ? "#b0c0ba" : "#66736d";
  const busy = fetchStatus === "fetching";

  const onSignUp = async () => {
    const { error } = await signUp.password({ emailAddress: email, password });
    if (error) return;
    await signUp.verifications.sendEmailCode();
    setPendingVerification(true);
  };

  const onVerify = async () => {
    const { error } = await signUp.verifications.verifyEmailCode({ code });
    if (error) return;
    if (signUp.status === "complete") {
      await signUp.finalize();
    }
  };

  if (pendingVerification) {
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
      <Text style={styles.title} className="text-ink">Create account</Text>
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
      {errors.fields.emailAddress && (
        <Text className="text-red-700 dark:text-red-300">{errors.fields.emailAddress.message}</Text>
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
      <Button title="Sign up" onPress={onSignUp} disabled={busy} />
      <Link className="text-accent" href="/sign-in">Already have an account? Sign in</Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", padding: 28, gap: 12 },
  title: { fontSize: 28, fontWeight: "700" },
  input: { borderWidth: 1, borderRadius: 8, padding: 12 },
});
