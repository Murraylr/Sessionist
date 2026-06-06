// PRD §9.7 / §13.9 – Authentication contracts.
// Google OAuth, email magic-link, JWT refresh.
//
// CURRENT STATUS: all tests FAIL (endpoints return 501).
// TARGET: pass once auth is implemented.

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Contract tests for the three auth endpoints.
/// They document the expected behaviour per PRD §13.9:
///   - Google OAuth token exchange → 200 + session JWT
///   - Email magic-link request → 200 (link sent)
///   - JWT refresh → 200 + new access token
///   - Malformed / missing inputs → 400 or 401
/// </summary>
public sealed class AuthTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    // ─── POST /auth/google ───────────────────────────────────────────────────

    /// <summary>
    /// A valid Google ID-token payload must result in a 200 with a JWT
    /// access token and a refresh token (or session cookie).
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task AuthGoogle_ValidIdToken_Returns200WithTokens()
    {
        var payload = new { idToken = "google-id-token-stub" };

        var response = await _client.PostAsJsonAsync("/auth/google", payload);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(
            doc.RootElement.TryGetProperty("accessToken", out _),
            "Response must contain 'accessToken'");
        Assert.True(
            doc.RootElement.TryGetProperty("refreshToken", out _),
            "Response must contain 'refreshToken'");
    }

    /// <summary>
    /// A missing or empty idToken body must return 400 Bad Request.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task AuthGoogle_MissingIdToken_Returns400()
    {
        var payload = new { }; // no idToken field

        var response = await _client.PostAsJsonAsync("/auth/google", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // ─── POST /auth/magic-link ───────────────────────────────────────────────

    /// <summary>
    /// A valid email address triggers the magic-link flow and returns 200.
    /// (The email itself is not validated in this contract test; the server
    /// should queue/send it and respond 200.)
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_ValidEmail_Returns200()
    {
        var payload = new { email = "qa@example.com" };

        var response = await _client.PostAsJsonAsync("/auth/magic-link", payload);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    /// <summary>
    /// A syntactically invalid email must return 400.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_InvalidEmail_Returns400()
    {
        var payload = new { email = "not-an-email" };

        var response = await _client.PostAsJsonAsync("/auth/magic-link", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// A missing email field must return 400.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_MissingEmail_Returns400()
    {
        var payload = new { };

        var response = await _client.PostAsJsonAsync("/auth/magic-link", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // ─── POST /auth/refresh ──────────────────────────────────────────────────

    /// <summary>
    /// A valid refresh token must return 200 with a new access token.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task AuthRefresh_ValidRefreshToken_Returns200WithNewAccessToken()
    {
        var payload = new { refreshToken = "valid-refresh-token-stub" };

        var response = await _client.PostAsJsonAsync("/auth/refresh", payload);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(
            doc.RootElement.TryGetProperty("accessToken", out _),
            "Response must contain 'accessToken'");
    }

    /// <summary>
    /// An expired or invalid refresh token must return 401 Unauthorized.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task AuthRefresh_InvalidRefreshToken_Returns401()
    {
        var payload = new { refreshToken = "" };

        var response = await _client.PostAsJsonAsync("/auth/refresh", payload);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
