// PRD §9.7 / §13.9 – /health contract.
// This test PASSES NOW to confirm the harness is wired correctly.

using System.Net;
using System.Text.Json;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// /health should always return 200 {ok:true}.
/// This test passes with the current stub implementation and acts as a
/// canary confirming WebApplicationFactory is set up correctly.
/// </summary>
public sealed class HealthTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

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
}
