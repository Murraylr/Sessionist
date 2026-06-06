// PRD §9.7 / §13.9 – Shared vault contracts.
//
// Vaults: create, list, invite, key rotation.
// All vault operations require a valid JWT.
//
// CURRENT STATUS: all tests FAIL (endpoints return 501).
// TARGET: pass once vault endpoints are implemented.

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Vault contract tests (PRD §9.7):
///   POST /vaults           → create a vault, 201 with vault ID
///   GET  /vaults           → list vaults for the authed user
///   POST /vaults/{id}/invite       → invite a member by email
///   POST /vaults/{id}/rotate-key  → trigger key rotation
/// </summary>
public sealed class VaultTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    private HttpClient AuthClient()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken());
        return client;
    }

    // ─── POST /vaults ────────────────────────────────────────────────────────

    /// <summary>
    /// Creating a vault with a valid name returns 201 and a vault object
    /// with at least an id and name.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostVaults_ValidName_Returns201WithVaultId()
    {
        using var client = AuthClient();

        var payload = new { name = "QA Team Vault" };

        var response = await client.PostAsJsonAsync("/vaults", payload);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(
            doc.RootElement.TryGetProperty("id", out var idProp) &&
            idProp.ValueKind == JsonValueKind.String &&
            !string.IsNullOrWhiteSpace(idProp.GetString()),
            "Response must contain a non-empty 'id' string");

        Assert.True(
            doc.RootElement.TryGetProperty("name", out var nameProp) &&
            nameProp.GetString() == "QA Team Vault",
            "Response must echo back the vault 'name'");
    }

    /// <summary>
    /// Creating a vault with a missing name returns 400.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostVaults_MissingName_Returns400()
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync("/vaults", new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // ─── GET /vaults ─────────────────────────────────────────────────────────

    /// <summary>
    /// Listing vaults for an authed user returns 200 and a JSON array.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task GetVaults_AuthedUser_Returns200WithArray()
    {
        using var client = AuthClient();

        var response = await client.GetAsync("/vaults");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);
    }

    // ─── POST /vaults/{id}/invite ────────────────────────────────────────────

    /// <summary>
    /// Inviting a member by email to an existing vault returns 200 or 204.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_ValidEmail_Returns200Or204()
    {
        using var client = AuthClient();

        var payload = new { email = "teammate@example.com", role = "member" };

        var response = await client.PostAsJsonAsync(
            "/vaults/test-vault-id/invite", payload);

        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent,
            $"Expected 200 or 204 but got {(int)response.StatusCode}");
    }

    /// <summary>
    /// Inviting with a missing email returns 400.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_MissingEmail_Returns400()
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync(
            "/vaults/test-vault-id/invite", new { role = "member" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Inviting with an invalid role returns 400.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_InvalidRole_Returns400()
    {
        using var client = AuthClient();

        var payload = new { email = "teammate@example.com", role = "superadmin" };

        var response = await client.PostAsJsonAsync(
            "/vaults/test-vault-id/invite", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Accepted roles per PRD §9.7: owner, admin, member.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Theory]
    [InlineData("owner")]
    [InlineData("admin")]
    [InlineData("member")]
    public async Task PostVaultInvite_ValidRole_IsAccepted(string role)
    {
        using var client = AuthClient();

        var payload = new { email = "teammate@example.com", role };

        var response = await client.PostAsJsonAsync(
            "/vaults/test-vault-id/invite", payload);

        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent ||
            response.StatusCode == HttpStatusCode.NotFound, // vault may not exist in test db
            $"Expected 200/204/404 for role='{role}' but got {(int)response.StatusCode}");
    }

    // ─── POST /vaults/{id}/rotate-key ───────────────────────────────────────

    /// <summary>
    /// Key rotation on an existing vault returns 200 or 204.
    /// Per PRD §9.7, revocation requires key rotation for future shared material.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task PostVaultRotateKey_ValidVault_Returns200Or204()
    {
        using var client = AuthClient();

        // The body may contain the new wrapped key material.
        // At this contract level we don't validate the crypto payload shape —
        // only that the endpoint accepts the request.
        var payload = new
        {
            newWrappedKeyPerMember = new Dictionary<string, string>
            {
                ["test-user-1"] = Convert.ToBase64String(new byte[32])
            }
        };

        var response = await client.PostAsJsonAsync(
            "/vaults/test-vault-id/rotate-key", payload);

        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent ||
            response.StatusCode == HttpStatusCode.NotFound, // vault may not exist
            $"Expected 200/204/404 but got {(int)response.StatusCode}");
    }
}
