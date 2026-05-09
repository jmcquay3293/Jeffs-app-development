// ============================================================
// Messages Screen
// Lists all message threads; tap to open a conversation.
// ============================================================

import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { apiClient } from "../../src/api/client";
import type { Thread, Message } from "@emr/types";

interface ThreadsResponse { threads: Thread[] }
interface MessagesResponse { messages: Message[]; hasMore: boolean }
interface SendResponse { id: string; body: string; sentAt: string; senderId: string }

export default function MessagesScreen() {
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [newMessage, setNewMessage] = useState("");
  const queryClient = useQueryClient();

  const { data: threadsData, isLoading: threadsLoading } = useQuery({
    queryKey: ["threads"],
    queryFn: () => apiClient.get<ThreadsResponse>("/messaging/threads"),
    refetchInterval: 30000,
  });

  const { data: messagesData, isLoading: messagesLoading } = useQuery({
    queryKey: ["messages", activeThreadId],
    queryFn: () =>
      apiClient.get<MessagesResponse>(`/messaging/threads/${activeThreadId}/messages`),
    enabled: !!activeThreadId,
  });

  const sendMutation = useMutation({
    mutationFn: (body: string) =>
      apiClient.post<SendResponse>(
        `/messaging/threads/${activeThreadId}/messages`,
        { body }
      ),
    onSuccess: () => {
      setNewMessage("");
      void queryClient.invalidateQueries({ queryKey: ["messages", activeThreadId] });
      void queryClient.invalidateQueries({ queryKey: ["threads"] });
    },
  });

  function formatThreadTime(thread: Thread) {
    const date = thread.lastMessageAt ? new Date(thread.lastMessageAt) : new Date(thread.createdAt);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }

  // ── Thread List ─────────────────────────────────────────────
  if (!activeThreadId) {
    if (threadsLoading) {
      return (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#1a56db" />
        </View>
      );
    }

    const threads = threadsData?.threads ?? [];

    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Messages</Text>
          <View style={styles.encryptedBadge}>
            <Ionicons name="lock-closed" size={11} color="#166534" />
            <Text style={styles.encryptedText}>End-to-end encrypted</Text>
          </View>
        </View>

        {threads.length === 0 ? (
          <View style={styles.centered}>
            <Ionicons name="chatbubbles-outline" size={56} color="#d1d5db" />
            <Text style={styles.emptyTitle}>No messages yet</Text>
          </View>
        ) : (
          <FlatList
            data={threads}
            keyExtractor={(t) => t.id}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.threadItem}
                onPress={() => setActiveThreadId(item.id)}
              >
                <View style={styles.avatarCircle}>
                  <Ionicons
                    name={item.threadType === "provider_patient" ? "person" : "people"}
                    size={18}
                    color="#fff"
                  />
                </View>
                <View style={styles.threadInfo}>
                  <Text style={styles.threadType}>
                    {item.threadType === "provider_patient"
                      ? "Patient Conversation"
                      : "Team Message"}
                  </Text>
                  <Text style={styles.threadPreview} numberOfLines={1}>
                    {item.participantIds.length} participants
                  </Text>
                </View>
                <Text style={styles.threadTime}>{formatThreadTime(item)}</Text>
              </TouchableOpacity>
            )}
          />
        )}
      </View>
    );
  }

  // ── Conversation View ────────────────────────────────────────
  const messages = messagesData?.messages ?? [];

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={88}
    >
      {/* Back header */}
      <View style={styles.convHeader}>
        <TouchableOpacity onPress={() => setActiveThreadId(null)} style={styles.backButton}>
          <Ionicons name="chevron-back" size={24} color="#1a56db" />
          <Text style={styles.backText}>Messages</Text>
        </TouchableOpacity>
        <View style={styles.encryptedBadge}>
          <Ionicons name="lock-closed" size={11} color="#166534" />
          <Text style={styles.encryptedText}>Encrypted</Text>
        </View>
      </View>

      {messagesLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#1a56db" />
        </View>
      ) : (
        <FlatList
          data={[...messages].reverse()}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.messageList}
          renderItem={({ item }) => (
            <View style={styles.messageBubbleRow}>
              <View style={styles.messageBubble}>
                <Text style={styles.messageBody}>{item.body}</Text>
                <Text style={styles.messageTime}>
                  {new Date(item.sentAt).toLocaleTimeString("en-US", {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </Text>
              </View>
            </View>
          )}
        />
      )}

      {/* Message composer */}
      <View style={styles.composer}>
        <TextInput
          style={styles.composerInput}
          placeholder="Type a secure message..."
          placeholderTextColor="#9ca3af"
          value={newMessage}
          onChangeText={setNewMessage}
          multiline
          maxLength={2000}
        />
        <TouchableOpacity
          style={[styles.sendButton, !newMessage.trim() && styles.sendButtonDisabled]}
          onPress={() => {
            if (newMessage.trim()) sendMutation.mutate(newMessage.trim());
          }}
          disabled={!newMessage.trim() || sendMutation.isPending}
        >
          {sendMutation.isPending ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="send" size={18} color="#fff" />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f9fafb" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  headerTitle: { fontSize: 18, fontWeight: "700", color: "#111827" },
  encryptedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#dcfce7",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 20,
  },
  encryptedText: { fontSize: 11, color: "#166534", fontWeight: "600" },
  emptyTitle: { fontSize: 16, fontWeight: "600", color: "#374151" },
  threadItem: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
    gap: 12,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#1a56db",
    alignItems: "center",
    justifyContent: "center",
  },
  threadInfo: { flex: 1 },
  threadType: { fontSize: 15, fontWeight: "600", color: "#111827" },
  threadPreview: { fontSize: 13, color: "#6b7280", marginTop: 2 },
  threadTime: { fontSize: 12, color: "#9ca3af" },
  convHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fff",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  backButton: { flexDirection: "row", alignItems: "center", gap: 4 },
  backText: { color: "#1a56db", fontSize: 16, fontWeight: "500" },
  messageList: { padding: 16, gap: 8 },
  messageBubbleRow: { alignItems: "flex-start" },
  messageBubble: {
    backgroundColor: "#fff",
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    padding: 12,
    maxWidth: "80%",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  messageBody: { fontSize: 15, color: "#111827", lineHeight: 21 },
  messageTime: { fontSize: 11, color: "#9ca3af", marginTop: 4, alignSelf: "flex-end" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    padding: 12,
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
    gap: 8,
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    backgroundColor: "#f3f4f6",
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    color: "#111827",
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#1a56db",
    alignItems: "center",
    justifyContent: "center",
  },
  sendButtonDisabled: { backgroundColor: "#93c5fd" },
});
