// PRD §9.7 / §13.9 – Authentication contract tests.
// Google OAuth, email magic-link, JWT refresh.
//
// Every test is designed to kill at least one mutation class:
//   - Skipping idToken/email validation → caught by missing-field 400 tests
//   - Returning tokens on any input → caught by happy-path schema tests
//   - Accepting empty refresh tokens → caught by empty-string 401 test
//   - Returning wrong status codes → caught by explicit status assertions
//   - Returning 200 on invalid email → caught by invalid-email 400 test

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Contract tests for the three auth endpoints.
/// PRD §13.9: Google OAuth + email magic-link; short-lived JWT access + refresh.
/// </summary>
public sealed class AuthTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    // ═══════════════════════════════════════════════════════════════════════════
    // POST /auth/google
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Happy path: valid Google ID-token → 200 with accessToken + refreshToken.
    /// Mutations killed: skipping token issuance, wrong status code, missing fields.
    /// </summary>
    [Fact]
    public async Task AuthGoogle_ValidIdToken_Returns200WithBothTokens()
    {
        var response = await _client.PostAsJsonAsync("/auth/google",
            new { idToken = "google-id-token-stub" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(
            doc.RootElement.TryGetProperty("accessToken", out var access) &&
            access.ValueKind == JsonValueKind.String &&
            !string.IsNullOrWhiteSpace(access.GetString()),
            "Response must contain a non-empty 'accessToken' string");

        Assert.True(
            doc.RootElement.TryGetProperty("refreshToken", out var refresh) &&
            refresh.ValueKind == JsonValueKind.String &&
            !string.IsNullOrWhiteSpace(refresh.GetString()),
            "Response must contain a non-empty 'refreshToken' string");
    }

    /// <summary>
    /// The returned accessToken must be a syntactically valid JWT (three dot-separated segments).
    /// Mutations killed: returning a plain string or fake token in place of a real JWT.
    /// </summary>
    [Fact]
    public async Task AuthGoogle_ValidIdToken_AccessTokenIsJwtShaped()
    {
        var response = await _client.PostAsJsonAsync("/auth/google",
            new { idToken = "google-id-token-stub" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);
        var accessToken = doc.RootElement.GetProperty("accessToken").GetString()!;

        // A JWT has exactly three base64url segments separated by dots.
        var parts = accessToken.Split('.');
        Assert.Equal(3, parts.Length);
        Assert.True(parts.All(p => p.Length > 0), "All JWT segments must be non-empty");
    }

    /// <summary>
    /// Missing idToken field → 400 Bad Request.
    /// Mutations killed: accepting any body without validation.
    /// </summary>
    [Fact]
    public async Task AuthGoogle_MissingIdToken_Returns400()
    {
        var response = await _client.PostAsJsonAsync("/auth/google", new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Empty string idToken → 400 Bad Request.
    /// Mutations killed: accepting empty idToken as valid.
    /// </summary>
    [Fact]
    public async Task AuthGoogle_EmptyIdToken_Returns400()
    {
        var response = await _client.PostAsJsonAsync("/auth/google",
            new { idToken = "" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Whitespace-only idToken → 400 Bad Request.
    /// Mutations killed: using string.IsNullOrEmpty instead of IsNullOrWhiteSpace.
    /// </summary>
    [Fact]
    public async Task AuthGoogle_WhitespaceIdToken_Returns400()
    {
        var response = await _client.PostAsJsonAsync("/auth/google",
            new { idToken = "   " });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // POST /auth/magic-link
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Happy path: valid email → 200 (link queued/sent).
    /// Mutations killed: wrong status code, not accepting valid email.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_ValidEmail_Returns200()
    {
        var response = await _client.PostAsJsonAsync("/auth/magic-link",
            new { email = "qa@example.com" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    /// <summary>
    /// Syntactically invalid email (no @) → 400.
    /// Mutations killed: skipping email format validation.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_InvalidEmail_NoAt_Returns400()
    {
        var response = await _client.PostAsJsonAsync("/auth/magic-link",
            new { email = "not-an-email" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Email with @ at position 0 (no local part) → 400.
    /// Mutations killed: only checking Contains('@') without position validation.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_InvalidEmail_AtAtStart_Returns400()
    {
        var response = await _client.PostAsJsonAsync("/auth/magic-link",
            new { email = "@example.com" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Missing email field → 400.
    /// Mutations killed: treating missing field as empty/valid.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_MissingEmail_Returns400()
    {
        var response = await _client.PostAsJsonAsync("/auth/magic-link", new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Empty email string → 400.
    /// Mutations killed: accepting empty string as valid email.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_EmptyEmail_Returns400()
    {
        var response = await _client.PostAsJsonAsync("/auth/magic-link",
            new { email = "" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // POST /auth/refresh
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Happy path: obtain a real refresh token via /auth/google, then exchange it.
    /// Mutations killed: not issuing a new accessToken, wrong status code.
    /// </summary>
    [Fact]
    public async Task AuthRefresh_ValidRefreshToken_Returns200WithNewAccessToken()
    {
        // Step 1: get a real refresh token via /auth/google.
        var googleResp = await _client.PostAsJsonAsync("/auth/google",
            new { idToken = "any-valid-google-token" });
        Assert.Equal(HttpStatusCode.OK, googleResp.StatusCode);

        var googleBody = await googleResp.Content.ReadAsStringAsync();
        using var googleDoc = JsonDocument.Parse(googleBody);
        var refreshToken = googleDoc.RootElement.GetProperty("refreshToken").GetString()!;
        Assert.False(string.IsNullOrWhiteSpace(refreshToken));

        // Step 2: exchange the refresh token for a new access token.
        var response = await _client.PostAsJsonAsync("/auth/refresh",
            new { refreshToken });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(
            doc.RootElement.TryGetProperty("accessToken", out var access) &&
            access.ValueKind == JsonValueKind.String &&
            !string.IsNullOrWhiteSpace(access.GetString()),
            "Refresh response must contain a non-empty 'accessToken'");
    }

    /// <summary>
    /// The new accessToken from a refresh must also be a valid JWT.
    /// Mutations killed: returning a non-JWT string as the new access token.
    /// </summary>
    [Fact]
    public async Task AuthRefresh_NewAccessToken_IsJwtShaped()
    {
        var googleResp = await _client.PostAsJsonAsync("/auth/google",
            new { idToken = "any-valid-google-token" });
        var googleBody = await googleResp.Content.ReadAsStringAsync();
        using var googleDoc = JsonDocument.Parse(googleBody);
        var refreshToken = googleDoc.RootElement.GetProperty("refreshToken").GetString()!;

        var response = await _client.PostAsJsonAsync("/auth/refresh",
            new { refreshToken });

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);
        var accessToken = doc.RootElement.GetProperty("accessToken").GetString()!;

        var parts = accessToken.Split('.');
        Assert.Equal(3, parts.Length);
    }

    /// <summary>
    /// Empty refresh token string → 401 Unauthorized.
    /// Mutations killed: accepting empty refresh token.
    /// </summary>
    [Fact]
    public async Task AuthRefresh_EmptyRefreshToken_Returns401()
    {
        var response = await _client.PostAsJsonAsync("/auth/refresh",
            new { refreshToken = "" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// A made-up (never-issued) refresh token → 401.
    /// Mutations killed: accepting any non-empty string as a valid refresh token.
    /// </summary>
    [Fact]
    public async Task AuthRefresh_FakeRefreshToken_Returns401()
    {
        var response = await _client.PostAsJsonAsync("/auth/refresh",
            new { refreshToken = "totally-made-up-token-that-was-never-issued" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// Missing refreshToken field → 401.
    /// Mutations killed: not checking for missing field.
    /// </summary>
    [Fact]
    public async Task AuthRefresh_MissingRefreshToken_Returns401()
    {
        var response = await _client.PostAsJsonAsync("/auth/refresh", new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Auth endpoint security: must NOT require a JWT (they are public)
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// /auth/google must be callable without an Authorization header.
    /// Mutations killed: accidentally protecting auth endpoints with [Authorize].
    /// </summary>
    [Fact]
    public async Task AuthGoogle_IsPublic_NoTokenRequired()
    {
        // No Authorization header — must not return 401.
        var response = await _client.PostAsJsonAsync("/auth/google",
            new { idToken = "google-id-token-stub" });

        Assert.NotEqual(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// /auth/magic-link must be callable without an Authorization header.
    /// </summary>
    [Fact]
    public async Task AuthMagicLink_IsPublic_NoTokenRequired()
    {
        var response = await _client.PostAsJsonAsync("/auth/magic-link",
            new { email = "test@example.com" });

        Assert.NotEqual(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
