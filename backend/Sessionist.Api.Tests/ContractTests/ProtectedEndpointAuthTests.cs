// PRD §9.7 / §13.9 – Auth-required contract tests.
// Every protected endpoint must return 401 when no bearer token is supplied
// and 401 when a token with a bad signature is supplied.
//
// Mutations killed by this class:
//   - Removing JWT middleware entirely → all 401-without-token tests fail
//   - Skipping signature validation → bad-signature 401 tests fail
//   - Accidentally protecting /billing/webhook → IsNotProtectedByJwt test fails
//   - Accidentally protecting /health → health public test fails

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Asserts that all protected endpoints return 401 when no bearer token is
/// supplied, and also when a token with a wrong signature is supplied.
/// </summary>
public sealed class ProtectedEndpointAuthTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    // ─── Endpoint lists ───────────────────────────────────────────────────────

    public static IEnumerable<object[]> ProtectedGetEndpoints =>
    [
        ["/sync/profiles"],
        ["/vaults"],
        ["/vaults/test-vault-id/audit"],
    ];

    public static IEnumerable<object[]> ProtectedPostEndpoints =>
    [
        ["/vaults"],
        ["/vaults/test-vault-id/invite"],
        ["/vaults/test-vault-id/rotate-key"],
        ["/billing/checkout"],
    ];

    public static IEnumerable<object[]> ProtectedPutEndpoints =>
    [
        ["/sync/profiles"],
    ];

    // ─── No-token → 401 ──────────────────────────────────────────────────────

    /// <summary>
    /// GET endpoints without a token → 401.
    /// Mutations killed: removing RequireAuthorization() from GET routes.
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedGetEndpoints))]
    public async Task Get_WithoutToken_Returns401(string path)
    {
        var response = await _client.GetAsync(path);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// POST endpoints without a token → 401.
    /// Mutations killed: removing RequireAuthorization() from POST routes.
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedPostEndpoints))]
    public async Task Post_WithoutToken_Returns401(string path)
    {
        var response = await _client.PostAsJsonAsync(path, new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// PUT endpoints without a token → 401.
    /// Mutations killed: removing RequireAuthorization() from PUT routes.
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedPutEndpoints))]
    public async Task Put_WithoutToken_Returns401(string path)
    {
        var response = await _client.PutAsJsonAsync(path, new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ─── Badly signed token → 401 ────────────────────────────────────────────

    /// <summary>
    /// GET endpoints with a token signed by the wrong key → 401.
    /// Mutations killed: skipping JWT signature validation (accepting any token).
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedGetEndpoints))]
    public async Task Get_WithBadlySignedToken_Returns401(string path)
    {
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BadlySignedBearerToken());

        var response = await client.GetAsync(path);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// POST endpoints with a token signed by the wrong key → 401.
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedPostEndpoints))]
    public async Task Post_WithBadlySignedToken_Returns401(string path)
    {
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BadlySignedBearerToken());

        var response = await client.PostAsJsonAsync(path, new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// PUT endpoints with a token signed by the wrong key → 401.
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedPutEndpoints))]
    public async Task Put_WithBadlySignedToken_Returns401(string path)
    {
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BadlySignedBearerToken());

        var response = await client.PutAsJsonAsync(path, new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ─── Malformed Authorization header ──────────────────────────────────────

    /// <summary>
    /// A completely garbage Authorization header value → must not be 200.
    /// Mutations killed: not validating Authorization header format.
    /// </summary>
    [Fact]
    public async Task SyncProfiles_Get_GarbageAuthHeader_NotOk()
    {
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.TryAddWithoutValidation("Authorization", "garbage-not-a-jwt");

        var response = await client.GetAsync("/sync/profiles");

        Assert.NotEqual(HttpStatusCode.OK, response.StatusCode);
    }

    // ─── /billing/webhook is NOT behind JWT auth ──────────────────────────────

    /// <summary>
    /// /billing/webhook must be publicly reachable (no JWT).
    /// Stripe calls it without a Bearer token; if it returned 401 that would
    /// break webhook processing.
    /// Mutations killed: accidentally adding RequireAuthorization() to the webhook route.
    /// </summary>
    [Fact]
    public async Task BillingWebhook_WithoutToken_IsNotUnauthorized()
    {
        // No auth header; Stripe-Signature is intentionally invalid → get 400 (sig fail).
        // But must NOT get 401.
        var request = new HttpRequestMessage(HttpMethod.Post, "/billing/webhook");
        request.Content = new StringContent(
            "{\"type\":\"checkout.session.completed\"}",
            System.Text.Encoding.UTF8,
            "application/json");
        request.Headers.Add("Stripe-Signature", "t=fake,v1=invalidsignature");

        var response = await _client.SendAsync(request);

        Assert.NotEqual(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ─── /health is public ────────────────────────────────────────────────────

    /// <summary>
    /// /health must be reachable without any token.
    /// Mutations killed: accidentally protecting /health.
    /// </summary>
    [Fact]
    public async Task Health_WithoutToken_Returns200()
    {
        var response = await _client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}
