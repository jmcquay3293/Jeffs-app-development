// ============================================================
// Route Map Screen
// Shows the provider's optimized driving route for today.
// Each stop is numbered; tapping opens navigation.
// ============================================================

import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Linking,
  ActivityIndicator,
} from "react-native";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { apiClient } from "../../src/api/client";
import type { RoutePlan } from "@emr/types";

export default function RouteScreen() {
  const { data: plan, isLoading, refetch } = useQuery({
    queryKey: ["route", "today"],
    queryFn: () => apiClient.get<RoutePlan | null>("/routes/today"),
    refetchInterval: 1000 * 60 * 5,
  });

  const optimizeMutation = useMutation({
    mutationFn: () => apiClient.post<RoutePlan>("/routes/optimize"),
    onSuccess: () => refetch(),
  });

  function openNavigation(lat: number, lng: number, address: string) {
    const encoded = encodeURIComponent(address);
    const url = `maps://maps.apple.com/?daddr=${encoded}&dirflg=d`;
    Linking.openURL(url).catch(() => {
      Linking.openURL(`https://maps.google.com/?daddr=${lat},${lng}`);
    });
  }

  function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  }

  if (isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#1a56db" />
        <Text style={styles.loadingText}>Loading route...</Text>
      </View>
    );
  }

  if (!plan) {
    return (
      <View style={styles.centered}>
        <Ionicons name="map-outline" size={64} color="#d1d5db" />
        <Text style={styles.emptyTitle}>No route plan yet</Text>
        <Text style={styles.emptySubtitle}>
          Tap below to generate your optimized driving route
        </Text>
        <TouchableOpacity
          style={styles.optimizeButton}
          onPress={() => optimizeMutation.mutate()}
          disabled={optimizeMutation.isPending}
        >
          {optimizeMutation.isPending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="navigate" size={18} color="#fff" />
              <Text style={styles.optimizeButtonText}>Optimize My Route</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  const waypoints = plan.waypoints ?? [];

  return (
    <View style={styles.container}>
      {/* Route Summary Bar */}
      <View style={styles.summaryBar}>
        <View style={styles.summaryItem}>
          <Ionicons name="location" size={16} color="#1a56db" />
          <Text style={styles.summaryText}>{waypoints.length} stops</Text>
        </View>
        <View style={styles.summaryItem}>
          <Ionicons name="car" size={16} color="#1a56db" />
          <Text style={styles.summaryText}>{plan.totalDistanceKm.toFixed(1)} km</Text>
        </View>
        <View style={styles.summaryItem}>
          <Ionicons name="time" size={16} color="#1a56db" />
          <Text style={styles.summaryText}>{plan.totalDriveMin} min drive</Text>
        </View>
        <TouchableOpacity onPress={() => optimizeMutation.mutate()} disabled={optimizeMutation.isPending}>
          <Ionicons name="refresh" size={20} color="#6b7280" />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.list}>
        {waypoints.map((wp, index) => (
          <View key={wp.appointmentId} style={styles.waypointCard}>
            {/* Drive time connector (not shown for first stop) */}
            {index > 0 && (
              <View style={styles.connector}>
                <View style={styles.connectorLine} />
                <View style={styles.connectorDriveTime}>
                  <Ionicons name="car-outline" size={12} color="#9ca3af" />
                  <Text style={styles.connectorText}>
                    {wp.drivingMinutesFromPrevious} min
                  </Text>
                </View>
              </View>
            )}

            <View style={styles.waypointRow}>
              {/* Sequence bubble */}
              <View style={[styles.seqBubble, index === 0 && styles.seqBubbleFirst]}>
                <Text style={styles.seqText}>{wp.sequence}</Text>
              </View>

              {/* Stop details */}
              <View style={styles.waypointInfo}>
                <Text style={styles.arrivalTime}>
                  Arrive {formatTime(wp.estimatedArrival)}
                </Text>
                <Text style={styles.address} numberOfLines={2}>
                  {wp.address}
                </Text>
              </View>

              {/* Navigate button */}
              <TouchableOpacity
                style={styles.navButton}
                onPress={() => openNavigation(wp.lat, wp.lng, wp.address)}
              >
                <Ionicons name="navigate-outline" size={20} color="#1a56db" />
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <Text style={styles.optimizedAt}>
          Route optimized {new Date(plan.optimizedAt).toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit",
          })}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f9fafb" },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 32,
    paddingBottom: 60,
  },
  loadingText: { color: "#6b7280", fontSize: 15 },
  emptyTitle: { fontSize: 18, fontWeight: "600", color: "#374151" },
  emptySubtitle: { fontSize: 14, color: "#9ca3af", textAlign: "center" },
  optimizeButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#1a56db",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 8,
  },
  optimizeButtonText: { color: "#fff", fontWeight: "600", fontSize: 15 },
  summaryBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fff",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  summaryItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  summaryText: { fontSize: 14, color: "#374151", fontWeight: "500" },
  list: { padding: 16 },
  waypointCard: { marginBottom: 4 },
  connector: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 22,
    marginVertical: 2,
    gap: 8,
  },
  connectorLine: { width: 2, height: 20, backgroundColor: "#d1d5db" },
  connectorDriveTime: { flexDirection: "row", alignItems: "center", gap: 3 },
  connectorText: { fontSize: 12, color: "#9ca3af" },
  waypointRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  seqBubble: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#e5e7eb",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  seqBubbleFirst: { backgroundColor: "#1a56db" },
  seqText: { fontWeight: "700", fontSize: 14, color: "#fff" },
  waypointInfo: { flex: 1, gap: 2 },
  arrivalTime: { fontSize: 13, fontWeight: "600", color: "#1a56db" },
  address: { fontSize: 14, color: "#374151" },
  navButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: "#eff6ff",
    marginLeft: 8,
  },
  optimizedAt: {
    textAlign: "center",
    color: "#9ca3af",
    fontSize: 12,
    marginTop: 16,
  },
});
