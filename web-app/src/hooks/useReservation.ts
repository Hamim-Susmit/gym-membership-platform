import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { endpoints } from "@/api/endpoints";

export function useReservation(cancel = false) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => cancel
      ? apiClient.patch(endpoints.bookings + "/" + id, { status: "CANCELLED" })
      : apiClient.post(endpoints.bookings, { classId: id }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["bookings"] });
      await client.invalidateQueries({ queryKey: ["classes"] });
    }
  });
}
