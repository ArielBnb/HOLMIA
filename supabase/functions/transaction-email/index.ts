// HOLMIA transaction completion email - Supabase Edge Function (Deno).
// Sends a confirmation email to Buyer, Seller, and Agent when a property is
// marked Sold or Rented. Uses RESEND_API_KEY (optional Supabase secret) for
// real SMTP/API delivery and falls back gracefully to a structured receipt
// when RESEND_API_KEY is not configured or for .example demo addresses.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

function formatGBP(amount: unknown): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "£0";
  return `£${Math.round(n).toLocaleString("en-GB")}`;
}

function escapeHtml(text: unknown): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type Recipient = { role: "Buyer" | "Seller" | "Agent"; name: string; email: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: authData } = await userClient.auth.getUser(authHeader.slice(7));
  if (!authData?.user) return json({ error: "Invalid session" }, 401);

  let body: { propertyId?: string; finalStatus?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  const propertyId = String(body.propertyId || "").trim();
  if (!propertyId) return json({ error: "propertyId is required" }, 400);

  const db = serviceKey
    ? createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })
    : userClient;

  const { data: prop, error: propErr } = await db
    .from("properties")
    .select("id, title, location, price, listing_type, property_type, status, seller_id, agent_id")
    .eq("id", propertyId)
    .single();

  if (propErr || !prop) return json({ error: "Property not found" }, 404);

  const callerId = authData.user.id;
  if (prop.seller_id !== callerId && prop.agent_id !== callerId) {
    return json({ error: "Only the assigned Seller or Agent can send completion emails." }, 403);
  }

  const finalStatus = String(body.finalStatus || prop.status || "").toLowerCase();
  if (finalStatus !== "sold" && finalStatus !== "rented") {
    return json({ error: "Property must be Sold or Rented to send completion emails." }, 400);
  }

  // Resolve accepted Buyer (sale offer or rental application)
  let buyerId: string | null = null;
  let agreedPrice: number = Number(prop.price) || 0;

  if (prop.listing_type === "rent" || finalStatus === "rented") {
    const { data: rental } = await db
      .from("rental_applications")
      .select("buyer_id")
      .eq("property_id", propertyId)
      .eq("status", "accepted")
      .order("decided_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (rental?.buyer_id) buyerId = rental.buyer_id;
  } else {
    const { data: offer } = await db
      .from("offers")
      .select("buyer_id, amount")
      .eq("property_id", propertyId)
      .eq("status", "accepted")
      .order("decided_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (offer?.buyer_id) {
      buyerId = offer.buyer_id;
      if (offer.amount) agreedPrice = Number(offer.amount);
    }
  }

  const partyIds: Array<{ role: Recipient["role"]; id: string }> = [];
  if (prop.seller_id) partyIds.push({ role: "Seller", id: prop.seller_id });
  if (prop.agent_id) partyIds.push({ role: "Agent", id: prop.agent_id });
  if (buyerId) partyIds.push({ role: "Buyer", id: buyerId });

  const uniqueIds = [...new Set(partyIds.map((p) => p.id))];
  const { data: profiles } = await db
    .from("profiles")
    .select("id, full_name, username")
    .in("id", uniqueIds);
  const nameById = new Map(
    (profiles ?? []).map((p: { id: string; full_name?: string; username?: string }) => [
      p.id,
      p.full_name || p.username || "HOLMIA User",
    ]),
  );

  const recipients: Recipient[] = [];
  if (serviceKey) {
    for (const party of partyIds) {
      try {
        const { data: u } = await db.auth.admin.getUserById(party.id);
        const email = u?.user?.email;
        if (email) {
          recipients.push({
            role: party.role,
            name: nameById.get(party.id) || party.role,
            email,
          });
        }
      } catch {
        // skip unresolvable user
      }
    }
  }

  const statusLabel = finalStatus === "rented" ? "Rented" : "Sold";
  const priceLabel = `${formatGBP(agreedPrice)}${prop.listing_type === "rent" ? "/mo" : ""}`;
  const subject = `HOLMIA — Confirmation: ${prop.title} is now ${statusLabel}`;
  const partiesSummary = recipients
    .map((r) => `${r.role}: ${r.name}`)
    .join(" | ");

  const resendKey = Deno.env.get("RESEND_API_KEY");
  const emailFrom = Deno.env.get("EMAIL_FROM") || "HOLMIA <onboarding@resend.dev>";

  let sentCount = 0;
  let skippedDemoCount = 0;
  const deliveryErrors: string[] = [];

  if (resendKey && recipients.length > 0) {
    for (const recipient of recipients) {
      if (recipient.email.endsWith(".example")) {
        skippedDemoCount += 1;
        continue;
      }

      const html = `
        <div style="font-family: Arial, sans-serif; background: #F6F5F0; padding: 24px; color: #292424;">
          <div style="max-width: 560px; margin: 0 auto; background: #FFFFFF; border: 1px solid #292424; border-radius: 8px; padding: 24px;">
            <p style="margin: 0 0 8px; font-size: 12px; letter-spacing: 1px; color: #B6331E; font-weight: bold;">HOLMIA MARKETPLACE</p>
            <h2 style="margin: 0 0 12px; font-size: 20px;">Transaction Confirmed — ${escapeHtml(statusLabel)}</h2>
            <p style="margin: 0 0 16px;">Hello ${escapeHtml(recipient.name)} (${escapeHtml(recipient.role)}),</p>
            <p style="margin: 0 0 16px;">This email confirms that the following property transaction has been completed on HOLMIA:</p>
            <div style="background: #F6F5F0; border-radius: 8px; padding: 14px; margin-bottom: 16px;">
              <p style="margin: 4px 0;"><strong>Property:</strong> ${escapeHtml(prop.title)}</p>
              <p style="margin: 4px 0;"><strong>Location:</strong> ${escapeHtml(prop.location)}</p>
              <p style="margin: 4px 0;"><strong>Final Status:</strong> ${escapeHtml(statusLabel)}</p>
              <p style="margin: 4px 0;"><strong>Agreed Price:</strong> ${escapeHtml(priceLabel)}</p>
              <p style="margin: 4px 0;"><strong>Parties:</strong> ${escapeHtml(partiesSummary)}</p>
            </div>
            <p style="margin: 0; font-size: 13px; color: #555;">Don't forget to rate your experience in the HOLMIA app so other users benefit from verified feedback.</p>
          </div>
        </div>
      `;

      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: emailFrom,
            to: [recipient.email],
            subject,
            html,
          }),
        });
        if (res.ok) {
          sentCount += 1;
        } else {
          const errText = await res.text().catch(() => "");
          deliveryErrors.push(`${recipient.role}: ${res.status} ${errText.slice(0, 100)}`);
        }
      } catch (err) {
        deliveryErrors.push(`${recipient.role}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return json({
    ok: true,
    simulated: !resendKey,
    sentCount,
    skippedDemoCount,
    subject,
    recipients: recipients.map((r) => ({ role: r.role, name: r.name, email: r.email })),
    deliveryErrors,
  });
});
