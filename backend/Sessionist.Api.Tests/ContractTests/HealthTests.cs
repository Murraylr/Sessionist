// PRD §9.7 / §13.9 – /health contract tests.
// /health must always return 200 {ok:true} and must be publicly accessible.

using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// /health endpoint contract tests.
/// This test passes both with the stub and with the real implementation.
/// Acts as a canary confirming WebApplicationFactory is set up correctly.
/// </summary>
public sealed class HealthTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    /// <summary>
    /// /health returns 200 with {ok:true} — the basic health contract.
    /// Mutations killed: returning wrong status, returning ok:false, omitting ok field.
    /// </summary>
    [Fact]
    public async Task Health_Returns200_WithOkTrue()
    {
        var response = await _client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(
            doc.RootElement.TryGetProperty("ok", out var okProp),
            "Response JSON must contain an 'ok' property");
        Assert.Equal(JsonValueKind.True, okProp.ValueKind);
    }

    /// <summary>
    /// /health must be accessible without an Authorization header.
    /// Mutations killed: accidentally protecting /health with JWT middleware.
    /// </summary>
    [Fact]
    public async Task Health_IsPublic_NoTokenRequired()
    {
        // No Authorization header — must still return 200.
        var response = await _client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    /// <summary>
    /// /health with a valid Bearer token still returns 200.
    /// Mutations killed: rejecting authenticated requests on public endpoints.
    /// </summary>
    [Fact]
    public async Task Health_WithValidToken_Returns200()
    {
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken());

        var response = await client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    /// <summary>
    /// /health response body must be valid JSON.
    /// Mutations killed: returning a non-JSON response body.
    /// </summary>
    [Fact]
    public async Task Health_ResponseBodyIsValidJson()
    {
        var response = await _client.GetAsync("/health");
        var body = await response.Content.ReadAsStringAsync();

        // Must not throw.
        using var doc = JsonDocument.Parse(body);
        Assert.NotNull(doc);
    }
}
