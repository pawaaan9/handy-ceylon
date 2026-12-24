import { formatLocalMobile } from "@/lib/format";

import type { AddressFormValues, AddressView } from "./schemas";

/** An empty address form, with the customer's own name and number filled in. */
export function newAddressValues(user: { displayName: string; phoneNumber: string | null }, isFirst: boolean): AddressFormValues {
  return {
    label: isFirst ? "Home" : "",
    recipientName: user.displayName,
    contactNumber: formatLocalMobile(user.phoneNumber),
    houseOrBuilding: "",
    street: "",
    city: "",
    district: "",
    postalCode: "",
    directions: "",
    latitude: "",
    longitude: "",
    // The server makes a customer's first address the default regardless.
    makeDefault: false,
  } as unknown as AddressFormValues;
}

export function addressValues(address: AddressView): AddressFormValues {
  return {
    label: address.label,
    recipientName: address.recipientName,
    contactNumber: formatLocalMobile(address.contactNumber),
    houseOrBuilding: address.houseOrBuilding,
    street: address.street,
    city: address.city,
    district: address.district,
    postalCode: address.postalCode ?? "",
    directions: address.directions ?? "",
    latitude: address.location ? String(address.location.lat) : "",
    longitude: address.location ? String(address.location.lng) : "",
    makeDefault: false,
  };
}
