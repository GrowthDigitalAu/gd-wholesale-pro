import db from "../db.server";
import { authenticate } from "../shopify.server";

// CORS Headers for storefront access
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function parsePositiveIntId(value) {
  const normalized = String(value ?? "").trim();
  if (!/^\d+$/.test(normalized)) return null;
  const parsed = Number.parseInt(normalized, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export const loader = async ({ request }) => {
  const { session } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = session?.shop || url.searchParams.get("shop");
  const rawFormId = url.searchParams.get("id");

  if (!shop) {
    return Response.json({ error: "Unauthorized store context" }, { headers: corsHeaders, status: 403 });
  }

  if (!rawFormId) {
    return Response.json({ error: "Missing form ID" }, { headers: corsHeaders, status: 400 });
  }

  const formId = parsePositiveIntId(rawFormId);
  if (!formId) {
    return Response.json({ error: "Invalid form ID" }, { headers: corsHeaders, status: 400 });
  }

  const form = await db.form.findFirst({
    where: { id: formId, shop },
  });

  if (!form) {
    return Response.json({ error: "Form not found" }, { headers: corsHeaders, status: 404 });
  }

  return Response.json({
    id: form.id,
    title: form.title,
    fields: JSON.parse(form.fields),
    settings: form.settings
  }, { headers: corsHeaders });
};

export const action = async ({ request }) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { session } = await authenticate.public.appProxy(request);
    const url = new URL(request.url);
    const shop = session?.shop || url.searchParams.get("shop");
    if (!shop) {
      return Response.json({ error: "Unauthorized store context" }, { headers: corsHeaders, status: 403 });
    }

    const body = await request.json();
    const { formId: rawFormId, data } = body;
    const formId = parsePositiveIntId(rawFormId);

    if (!formId || !data || typeof data !== "object") {
      return Response.json({ error: "Invalid data" }, { headers: corsHeaders, status: 400 });
    }

    const form = await db.form.findFirst({
      where: { id: formId, shop },
      select: { id: true },
    });

    if (!form) {
      return Response.json({ error: "Form not found" }, { headers: corsHeaders, status: 404 });
    }

    // Sanitize phone numbers in data
    Object.keys(data).forEach(key => {
      if ((key.toLowerCase().includes('phone') || key.toLowerCase().includes('mobile')) && typeof data[key] === 'string') {
        data[key] = data[key].replace(/-/g, "");
      }
    });

    await db.formSubmission.create({
      data: {
        formId: form.id,
        data: JSON.stringify(data),
      }
    });

    return Response.json({ success: true }, { headers: corsHeaders });
  } catch (error) {
    if (error instanceof Response) {
      throw error;
    }
    console.error("Form Submission Error:", error);
    return Response.json({ error: "Server Error" }, { headers: corsHeaders, status: 500 });
  }
};
