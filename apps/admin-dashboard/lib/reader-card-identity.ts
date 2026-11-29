import { database } from "./supabase";
import { isDigitalCardPayload, normalizePhysicalCardUid, parseDigitalCardPayload, sanitizeCardPayload } from "./card-scanner";

type CardOwner = { first_name: string; last_name: string; is_active: boolean; user_role: string; membership_status: string; membership_expires_at: string | null };
export type IdentifiedReaderCard = { user_id: string; librarycard_rfid: string; users: CardOwner; method: "Digital QR" | "Physical RFID" };

/** Identifies a card only. Visit processing belongs to the reader station. */
export async function identifyReaderCard(rawPayload: string): Promise<IdentifiedReaderCard> {
  const payload = sanitizeCardPayload(rawPayload);
  const digitalUid = parseDigitalCardPayload(payload);
  if (!digitalUid && isDigitalCardPayload(payload)) throw new Error("That Digital ID is invalid. Ask the reader to reopen their current card.");
  const uid = digitalUid ?? normalizePhysicalCardUid(payload);
  if (uid.length < 4 || uid.length > 50) throw new Error("Scan a valid RFID card or Digital ID.");
  const { data, error } = await database().schema("sora_v2").from("librarycard")
    .select("user_id,librarycard_rfid,users(first_name,last_name,is_active,user_role,membership_status,membership_expires_at)")
    .eq("is_active", true).is("deactivated_at", null).eq("librarycard_rfid", uid).limit(1).maybeSingle();
  if (error) throw error;
  const card = data as unknown as Omit<IdentifiedReaderCard, "method"> | null;
  if (!card?.librarycard_rfid || !card.users)
    throw new Error("No active library card found. Ask staff to activate or link this card first.");
  return { ...card, method: digitalUid ? "Digital QR" : "Physical RFID" };
}
