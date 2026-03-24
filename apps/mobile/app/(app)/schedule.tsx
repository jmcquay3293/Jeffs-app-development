// ============================================================
// Today's Schedule Screen
// Shows the provider their appointments for today in order.
// Swipe right to update visit status.
// ============================================================

import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { apiClient } from "../../src/api/client";
import type { Appointment } from "@emr/types";

// Maps status to a display-friendly label and color
const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  scheduled:   { label: "Scheduled",   color: "#374151", bg: "#f3f4f6" },
  confirmed:   { label: "Confirmed",   color: "#1d4ed8", bg: "#dbeafe" },
  en_route:    { label: "En Route",    color: "#b45309", bg: "#fef3c7" },
  arrived:     { label: "Arrived",     color: "#0f766e", bg: "#ccfbf1" },
  in_progress: { label: "In Progress", color: "#6d28d9", bg: "#ede9fe" },
  completed:   { label: "Completed",   color: "#166534", bg: "#dcfce7" },
  cancelled:   { label: "Cancelled",   color: "#991b1b", bg: "#fee2e2" },
};

const VISIT_TYPE_LABELS: Record<string, string> = {
  wound_care: "Wound Care",
  home_visit_physician: "Physician Visit",
  physical_therapy: "Physical Therapy",
  occupational_therapy: "Occupational Therapy",
  speech_therapy: "Speech Therapy",
  nursing: "Nursing",
  other: "Visit",
};

export default function ScheduleScreen() {
  const queryClient = useQueryClient();
  const router = useRouter();

  const { data, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ["schedule", "today"],
    queryFn: () => apiClient.get<{ date: string; appointments: Appointment[] }>("/schedule/today"),
    refetchInterval: 1000 * 60 * 5, // Refresh every 5 minutes
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiClient.patch(`/schedule/appointments/${id}/status`, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["schedule"] });
    },
  });

  const appointments = data?.appointments ?? [];

  function formatTime(isoString: string) {
    return new Date(isoString).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  }

  function renderAppointment({ item, index }: { item: Appointment; index: number }) {
    const statusConfig = STATUS_CONFIG[item.status] ?? STATUS_CONFIG.scheduled!;
    const visitLabel = VISIT_TYPE_LABELS[item.visitType] ?? "Visit";

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => router.push(`/(app)/appointment/${item.id}`)}
        activeOpacity={0.7}
      >
        {/* Sequence Number */}
        <View style={styles.seqBadge}>
          <Text style={styles.seqText}>{index + 1}</Text>
        </View>

        <View style={styles.cardContent}>
          {/* Time */}
          <Text style={styles.time}>
            {formatTime(item.scheduledStart)} — {formatTime(item.scheduledEnd)}
          </Text>

          {/* Visit Type */}
          <Text style={styles.visitType}>{visitLabel}</Text>

          {/* Address */}
          <View style={styles.addressRow}>
            <Ionicons name="location-outline" size={14} color="#6b7280" />
            <Text style={styles.address} numberOfLines={1}>
              {item.address ?? "Address loading..."}
            </Text>
          </View>
        </View>

        {/* Status Badge */}
        <View style={[styles.statusBadge, { backgroundColor: statusConfig.bg }]}>
          <Text style={[styles.statusText, { color: statusConfig.color }]}>
            {statusConfig.label}
          </Text>
        </View>
      </TouchableOpacity>
    );
  }

  if (isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#1a56db" />
        <Text style={styles.loadingText}>Loading your schedule...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Date Header */}
      <View style={styles.dateHeader}>
        <Text style={styles.dateText}>
          {new Date().toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}
        </Text>
        <Text style={styles.countText}>
          {appointments.length} {appointments.length === 1 ? "visit" : "visits"}
        </Text>
      </View>

      {appointments.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="calendar-outline" size={56} color="#d1d5db" />
          <Text style={styles.emptyTitle}>No visits scheduled</Text>
          <Text style={styles.emptySubtitle}>You have no appointments for today</Text>
        </View>
      ) : (
        <FlatList
          data={appointments}
          keyExtractor={(item) => item.id}
          renderItem={renderAppointment}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#1a56db"
            />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f9fafb",
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  loadingText: {
    color: "#6b7280",
    fontSize: 15,
  },
  dateHeader: {
    backgroundColor: "#fff",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  dateText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111827",
  },
  countText: {
    fontSize: 14,
    color: "#6b7280",
  },
  list: {
    padding: 16,
    gap: 12,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
    marginBottom: 10,
  },
  seqBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#1a56db",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  seqText: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 14,
  },
  cardContent: {
    flex: 1,
    gap: 3,
  },
  time: {
    fontSize: 13,
    color: "#6b7280",
    fontWeight: "500",
  },
  visitType: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111827",
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  address: {
    fontSize: 13,
    color: "#6b7280",
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    marginLeft: 8,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "600",
  },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingBottom: 60,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#374151",
  },
  emptySubtitle: {
    fontSize: 14,
    color: "#9ca3af",
  },
});
