import { isUnlimitedCapacity } from "@/lib/event-capacity";

type SiteEventAvailability = {
  status?: string;
  seatsLeft?: number;
  booked?: number;
  capacity?: number;
  hideCapacity?: boolean;
  bookingClosed?: boolean;
  bookingOptions?: {
    seatsLeft: number;
    capacity: number;
  }[];
};

export function isSiteEventSoldOut(event: SiteEventAvailability) {
  if (event.bookingClosed) {
    return true;
  }

  const normalizedStatus = (event.status ?? "").trim().toUpperCase();
  if (normalizedStatus === "SOLD OUT" || normalizedStatus.includes("SOLD OUT")) {
    return true;
  }

  if (event.bookingOptions?.length) {
    return !event.bookingOptions.some(
      (option) => option.capacity > 0 && option.seatsLeft > 0,
    );
  }

  const capacity = event.capacity ?? 0;
  if (event.hideCapacity || isUnlimitedCapacity(capacity)) {
    return false;
  }

  if (capacity <= 0) {
    return false;
  }

  const seatsLeft = typeof event.seatsLeft === "number"
    ? event.seatsLeft
    : Math.max(capacity - (event.booked ?? 0), 0);

  return seatsLeft <= 0;
}