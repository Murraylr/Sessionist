// PRD §9.7 / §13.9 – Billing contracts (Stripe seat-based).
//
// POST /billing/checkout  → create a Stripe Checkout session for Team seats
// POST /billing/webhook   → validate Stripe webhook signature and process events
//
// CURRENT STATUS: all tests FAIL (endpoints return 501).
// TARGET: pass once billing endpoints are implemented.

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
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
    private readonly HttpClient _client = factory.CreateClient();

    private HttpClient AuthClient()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken());
        return client;
    }

    // ─── POST /billing/checkout ──────────────────────────────────────────────

    /// <summary>
    /// A valid checkout request (authed user, seat count) returns 200 with a
    /// Stripe Checkout URL or session ID.
    /// PRD §11.1: Team = $7/seat/month billed annually.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostBillingCheckout_ValidRequest_Returns200WithCheckoutUrl()
    {
        using var client = AuthClient();

        var payload = new { seats = 5 };

        var response = await client.PostAsJsonAsync("/billing/checkout", payload);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        // The response must contain either a checkout URL or a session ID.
        bool hasUrl = doc.RootElement.TryGetProperty("checkoutUrl", out var urlProp)
                      && urlProp.ValueKind == JsonValueKind.String
                      && !string.IsNullOrWhiteSpace(urlProp.GetString());

        bool hasSessionId = doc.RootElement.TryGetProperty("sessionId", out var sidProp)
                            && sidProp.ValueKind == JsonValueKind.String
                            && !string.IsNullOrWhiteSpace(sidProp.GetString());

        Assert.True(
            hasUrl || hasSessionId,
            "Response must contain 'checkoutUrl' or 'sessionId'");
    }

    /// <summary>
    /// Zero or negative seat count must return 400.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task PostBillingCheckout_InvalidSeatCount_Returns400(int seats)
    {
        using var client = AuthClient();

        var payload = new { seats };

        var response = await client.PostAsJsonAsync("/billing/checkout", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // ─── POST /billing/webhook ───────────────────────────────────────────────

    /// <summary>
    /// The webhook endpoint requires a Stripe-Signature header.
    /// A request without the header should return 400 (bad request / missing sig).
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_MissingStripeSignature_Returns400()
    {
        // No auth token and no Stripe-Signature header.
        var payload = new StringContent(
            "{\"type\":\"checkout.session.completed\"}",
            Encoding.UTF8,
            "application/json");

        var response = await _client.PostAsync("/billing/webhook", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// A webhook request with a syntactically present but invalid Stripe-Signature
    /// must return 400 (signature validation failure).
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_InvalidStripeSignature_Returns400()
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(
            "{\"type\":\"checkout.session.completed\",\"data\":{\"object\":{}}}",
            Encoding.UTF8,
            "application/json");

        // An obviously invalid Stripe signature header.
        request.Headers.Add("Stripe-Signature", "t=fake,v1=invalidsignature");

        var response = await _client.SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// The /billing/webhook endpoint must be publicly accessible (no Bearer token
    /// required — Stripe calls it directly).  A missing Authorization header must
    /// NOT result in 401 (it should succeed or fail on sig validation, not auth).
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostBillingWebhook_IsNotProtectedByJwt()
    {
        // No Authorization header — Stripe doesn't send one.
        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(
            "{\"type\":\"checkout.session.completed\"}",
            Encoding.UTF8,
            "application/json");
        request.Headers.Add("Stripe-Signature", "t=fake,v1=invalidsignature");

        var response = await _client.SendAsync(request);

        // Must NOT be 401 (that would mean it's behind JWT auth, which is wrong
        // for a Stripe webhook).  400 or 200 are both acceptable depending on
        // whether the test sig passes validation.
        Assert.NotEqual(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
