/**
 * Cloudflare Worker to capture abandoned HubSpot form submissions
 * Creates/updates HubSpot contacts with abandonment tag
 */

interface Env {
  HUBSPOT_TOKEN: string;
}

interface AbandonmentData {
  email: string;
  formId?: string;
  pageUrl?: string;
  formName?: string;
}

interface HubSpotContactProperties {
  email: string;
  form_abandonment_status?: string;
  form_abandonment_page?: string;
  form_abandonment_form_id?: string;
  form_abandonment_form_name?: string;
}

/**
 * Validates email format
 */
function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Creates or updates a HubSpot contact
 */
async function createOrUpdateHubSpotContact(
  data: AbandonmentData,
  token: string
): Promise<Response> {
  const properties: HubSpotContactProperties = {
    email: data.email,
    form_abandonment_status: 'Started form - did not finish',
  };

  if (data.pageUrl) {
    properties.form_abandonment_page = data.pageUrl;
  }
  if (data.formId) {
    properties.form_abandonment_form_id = data.formId;
  }
  if (data.formName) {
    properties.form_abandonment_form_name = data.formName;
  }

  // HubSpot API v3 - Create or update contact (upsert by email)
  const response = await fetch(
    'https://api.hubapi.com/crm/v3/objects/contacts',
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties,
      }),
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    console.error('HubSpot API error:', response.status, errorText);
    throw new Error(`HubSpot API error: ${response.status}`);
  }

  return response;
}

/**
 * Main worker handler
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    // Only allow POST requests
    if (request.method !== 'POST') {
      return new Response('Method not allowed', {
        status: 405,
        headers: {
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    try {
      // Parse request body
      const data: AbandonmentData = await request.json();

      // Validate email
      if (!data.email || !isValidEmail(data.email)) {
        return new Response(
          JSON.stringify({ error: 'Invalid or missing email address' }),
          {
            status: 400,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
            },
          }
        );
      }

      // Check for HubSpot token
      if (!env.HUBSPOT_TOKEN) {
        console.error('HUBSPOT_TOKEN not configured');
        return new Response(
          JSON.stringify({ error: 'Server configuration error' }),
          {
            status: 500,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
            },
          }
        );
      }

      // Create or update HubSpot contact
      await createOrUpdateHubSpotContact(data, env.HUBSPOT_TOKEN);

      return new Response(
        JSON.stringify({ success: true, message: 'Contact created/updated' }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    } catch (error) {
      console.error('Worker error:', error);
      return new Response(
        JSON.stringify({
          error: 'Internal server error',
          message: error instanceof Error ? error.message : 'Unknown error',
        }),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }
  },
};

