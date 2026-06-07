// PRD §9.7 / §13.9 – Billing contract tests (Stripe seat-based).
//
// POST /billing/checkout  → JWT required; create a Stripe Checkout session
// POST /billing/webhook   → PUBLIC (no JWT); validate Stripe-Signature, process event
//
// Mutations killed by this class:
//   - Not checking Stripe-Signature header → missing-sig 400 tests fail
//   - Accepting invalid signatures → bad-sig 400 tests fail
//   - Accepting 0/negative seat counts → invalid-seats 400 tests fail
//   - Not returning checkoutUrl/sessionId → happy-path schema tests fail
//   - Protecting webhook with JWT → IsNotProtectedByJwt tests fail
//   - Not protecting checkout with JWT → checkout-no-token 401 tests fail
//   - Not binding signature to payload body → different-body 400 test fails

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Billing contract tests (PRD §13.9 / §11.1).
/// Stripe seat-based billing: checkout session creation + webhook handling.
/// </summary>
public sealed class BillingTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    // The Stripe webhook secret must match what Program.cs uses.
    // This is the test/in-memory value only — not a real Stripe secret.
    private const string TestWebhookSecret = "whsec_test_secret";

    private HttpClient AuthClient(string userId = "billing-user-1", string email = "billing@example.com")
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken(userId, email));
        return client;
    }

    // Build a valid Stripe-Signature header value using HMAC-SHA256.
    private static string BuildStripeSignature(string payload, string secret, string? timestamp = null)
    {
        timestamp ??= DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString();
        var signed  = Encoding.UTF8.GetBytes($"{timestamp}.{payload}");
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
        var hexHash = Convert.ToHexString(hmac.ComputeHash(signed)).ToLowerInvariant();
        return $"t={timestamp},v1={hexHash}";
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // POST /billing/checkout
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Happy path: authed user with valid seat count → 200 with checkoutUrl or sessionId.
    /// PRD §11.1: Team = $7/seat/month billed annually.
    /// Mutations killed: not returning checkout fields, wrong status code.
    /// </summary>
    [Fact]
    public async Task PostBillingCheckout_ValidRequest_Returns200WithCheckoutUrl()
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync("/billing/checkout", new { seats = 5 });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        bool hasUrl = doc.RootElement.TryGetProperty("checkoutUrl", out var urlProp)
                      && urlProp.ValueKind == JsonValueKind.String
                      && !string.IsNullOrWhiteSpace(urlProp.GetString());

        bool hasSessionId = doc.RootElement.TryGetProperty("sessionId", out var sidProp)
                            && sidProp.ValueKind == JsonValueKind.String
                            && !string.IsNullOrWhiteSpace(sidProp.GetString());

        Assert.True(hasUrl || hasSessionId,
            "Response must contain 'checkoutUrl' or 'sessionId'");
    }

    /// <summary>
    /// Minimum valid seat count (1 seat) must be accepted.
    /// Mutations killed: off-by-one (rejecting 1 seat).
    /// </summary>
    [Fact]
    public async Task PostBillingCheckout_OneSeat_Returns200()
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync("/billing/checkout", new { seats = 1 });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    /// <summary>
    /// Two different checkout requests must produce distinct session IDs.
    /// Mutations killed: always returning the same session ID.
    /// </summary>
    [Fact]
    public async Task PostBillingCheckout_TwoRequests_GetDistinctSessionIds()
    {
        using var client = AuthClient("checkout-distinct-user", "cdn@example.com");

        var resp1 = await client.PostAsJsonAsync("/billing/checkout", new { seats = 3 });
        var resp2 = await client.PostAsJsonAsync("/billing/checkout", new { seats = 5 });

        Assert.Equal(HttpStatusCode.OK, resp1.StatusCode);
        Assert.Equal(HttpStatusCode.OK, resp2.StatusCode);

        using var doc1 = JsonDocument.Parse(await resp1.Content.ReadAsStringAsync());
        using var doc2 = JsonDocument.Parse(await resp2.Content.ReadAsStringAsync());

        string? GetAnyId(JsonDocument doc)
        {
            if (doc.RootElement.TryGetProperty("sessionId", out var sid)) return sid.GetString();
            if (doc.RootElement.TryGetProperty("checkoutUrl", out var url)) return url.GetString();
            return null;
        }

        var id1 = GetAnyId(doc1);
        var id2 = GetAnyId(doc2);
        Assert.NotEqual(id1, id2);
    }

    /// <summary>
    /// Zero or negative seat count → 400 Bad Request.
    /// Mutations killed: not validating seat count.
    /// </summary>
    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task PostBillingCheckout_InvalidSeatCount_Returns400(int seats)
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync("/billing/checkout", new { seats });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Missing seats field → 400.
    /// Mutations killed: not checking for required seats field.
    /// </summary>
    [Fact]
    public async Task PostBillingCheckout_MissingSeats_Returns400()
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync("/billing/checkout", new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// /billing/checkout without a token → 401.
    /// Mutations killed: not protecting checkout with JWT.
    /// </summary>
    [Fact]
    public async Task PostBillingCheckout_WithoutToken_Returns401()
    {
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/billing/checkout", new { seats = 5 });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // POST /billing/webhook
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Happy path: valid Stripe-Signature + event payload → 200.
    /// Mutations killed: not accepting valid webhooks, always returning error.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_ValidSignature_Returns200()
    {
        var payload = "{\"type\":\"checkout.session.completed\",\"data\":{\"object\":{}}}";
        var sig     = BuildStripeSignature(payload, TestWebhookSecret);

        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(payload, Encoding.UTF8, "application/json");
        request.Headers.Add("Stripe-Signature", sig);

        using var client = factory.CreateClient();
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    /// <summary>
    /// Valid webhook with client_reference_id processes checkout.session.completed.
    /// Response must include received:true.
    /// Mutations killed: not handling checkout.session.completed type.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_CheckoutCompleted_Returns200WithReceived()
    {
        var payload = """{"type":"checkout.session.completed","data":{"object":{"client_reference_id":"user-123","customer":"cus_test"}}}""";
        var sig     = BuildStripeSignature(payload, TestWebhookSecret);

        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(payload, Encoding.UTF8, "application/json");
        request.Headers.Add("Stripe-Signature", sig);

        using var client = factory.CreateClient();
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(
            doc.RootElement.TryGetProperty("received", out _),
            "Webhook 200 response must contain 'received' field");
    }

    /// <summary>
    /// Missing Stripe-Signature header → 400.
    /// Mutations killed: not checking for Stripe-Signature header.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_MissingStripeSignature_Returns400()
    {
        using var client = factory.CreateClient();

        var payload = new StringContent(
            "{\"type\":\"checkout.session.completed\"}",
            Encoding.UTF8, "application/json");

        var response = await client.PostAsync("/billing/webhook", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Syntactically present but invalid Stripe-Signature → 400.
    /// Mutations killed: accepting any non-empty signature string.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_InvalidStripeSignature_Returns400()
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(
            "{\"type\":\"checkout.session.completed\",\"data\":{\"object\":{}}}",
            Encoding.UTF8, "application/json");
        request.Headers.Add("Stripe-Signature", "t=fake,v1=invalidsignature");

        using var client = factory.CreateClient();
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// A valid-format signature signed with the WRONG secret → 400.
    /// Mutations killed: not actually validating the HMAC (just checking header format).
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_WrongSecretSignature_Returns400()
    {
        var payload = "{\"type\":\"checkout.session.completed\"}";
        var sig     = BuildStripeSignature(payload, "wrong-secret-key");

        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(payload, Encoding.UTF8, "application/json");
        request.Headers.Add("Stripe-Signature", sig);

        using var client = factory.CreateClient();
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// A valid signature for a DIFFERENT payload body → 400.
    /// Mutations killed: not binding the HMAC signature to the actual request body.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_SignatureForDifferentBody_Returns400()
    {
        var signedPayload = "{\"type\":\"original.event\"}";
        var actualPayload = "{\"type\":\"checkout.session.completed\"}";
        var sig           = BuildStripeSignature(signedPayload, TestWebhookSecret);

        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(actualPayload, Encoding.UTF8, "application/json");
        request.Headers.Add("Stripe-Signature", sig);

        using var client = factory.CreateClient();
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// /billing/webhook must NOT require a JWT (Stripe calls it without one).
    /// Mutations killed: accidentally adding RequireAuthorization() to the webhook route.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_IsNotProtectedByJwt()
    {
        // No Authorization header.  Should get 400 (invalid sig), NOT 401.
        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(
            "{\"type\":\"checkout.session.completed\"}",
            Encoding.UTF8, "application/json");
        request.Headers.Add("Stripe-Signature", "t=fake,v1=invalidsignature");

        using var client = factory.CreateClient();
        var response = await client.SendAsync(request);

        Assert.NotEqual(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// Webhook with valid JWT AND valid Stripe-Signature must still return 200.
    /// Mutations killed: rejecting requests that happen to carry a Bearer token.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_WithTokenAndValidSig_Returns200()
    {
        var payload = "{\"type\":\"customer.subscription.updated\",\"data\":{\"object\":{}}}";
        var sig     = BuildStripeSignature(payload, TestWebhookSecret);

        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(payload, Encoding.UTF8, "application/json");
        request.Headers.Add("Stripe-Signature", sig);
        request.Headers.TryAddWithoutValidation("Authorization", JwtHelper.BearerToken());

        using var client = factory.CreateClient();
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}
