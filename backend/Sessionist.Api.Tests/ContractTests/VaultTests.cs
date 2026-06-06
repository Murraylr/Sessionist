// PRD §9.7 / §13.9 – Shared vault contract tests.
//
// Vaults: create, list, invite, key rotation.
// All vault operations require a valid JWT.
// Roles: owner, admin, member.
//
// Mutations killed by this class:
//   - Returning 200 instead of 201 on create → PostVaults_ValidName_Returns201 fails
//   - Not including id/name in create response → PostVaults_ValidName_Returns201 fails
//   - Accepting any role string → invalid-role 400 tests fail
//   - Skipping email validation in invite → missing-email 400 tests fail
//   - Skipping auth → 401 tests fail
//   - Not persisting vaults → list-after-create test fails
//   - Always returning the same vault ID → distinct-ids test fails

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Vault contract tests (PRD §9.7).
/// </summary>
public sealed class VaultTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private HttpClient AuthClient(string userId = "vault-owner-1", string email = "owner@example.com")
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken(userId, email));
        return client;
    }

    // Helper: create a vault owned by the given client and return its ID.
    private static async Task<string> CreateVaultAsync(HttpClient client, string name = "Test Vault")
    {
        var resp = await client.PostAsJsonAsync("/vaults", new { name });
        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("id").GetString()!;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // POST /vaults — create
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Creating a vault with a valid name returns 201 with id and name.
    /// Mutations killed: wrong status code (200 instead of 201), missing id/name fields.
    /// </summary>
    [Fact]
    public async Task PostVaults_ValidName_Returns201WithVaultId()
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync("/vaults", new { name = "QA Team Vault" });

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
    /// Each created vault gets a unique ID (not a fixed/hardcoded value).
    /// Mutations killed: always returning the same vault ID.
    /// </summary>
    [Fact]
    public async Task PostVaults_TwoVaults_GetDistinctIds()
    {
        using var client = AuthClient("distinct-id-user", "di@example.com");

        var resp1 = await client.PostAsJsonAsync("/vaults", new { name = "Vault One" });
        var resp2 = await client.PostAsJsonAsync("/vaults", new { name = "Vault Two" });

        Assert.Equal(HttpStatusCode.Created, resp1.StatusCode);
        Assert.Equal(HttpStatusCode.Created, resp2.StatusCode);

        using var doc1 = JsonDocument.Parse(await resp1.Content.ReadAsStringAsync());
        using var doc2 = JsonDocument.Parse(await resp2.Content.ReadAsStringAsync());

        var id1 = doc1.RootElement.GetProperty("id").GetString();
        var id2 = doc2.RootElement.GetProperty("id").GetString();

        Assert.NotEqual(id1, id2);
    }

    /// <summary>
    /// Creating a vault with a missing name returns 400.
    /// Mutations killed: accepting empty/missing name as valid.
    /// </summary>
    [Fact]
    public async Task PostVaults_MissingName_Returns400()
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync("/vaults", new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Creating a vault with an empty name returns 400.
    /// Mutations killed: IsNullOrEmpty vs IsNullOrWhiteSpace.
    /// </summary>
    [Fact]
    public async Task PostVaults_EmptyName_Returns400()
    {
        using var client = AuthClient();

        var response = await client.PostAsJsonAsync("/vaults", new { name = "" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // GET /vaults — list
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Listing vaults for an authed user returns 200 and a JSON array.
    /// Mutations killed: returning wrong status, returning non-array.
    /// </summary>
    [Fact]
    public async Task GetVaults_AuthedUser_Returns200WithArray()
    {
        using var client = AuthClient("list-vaults-user", "list@example.com");

        var response = await client.GetAsync("/vaults");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);
    }

    /// <summary>
    /// After creating a vault, GET /vaults returns at least that vault.
    /// Mutations killed: not persisting vaults, returning empty after create.
    /// </summary>
    [Fact]
    public async Task GetVaults_AfterCreate_IncludesCreatedVault()
    {
        using var client = AuthClient("list-after-create-user", "lac@example.com");

        var vaultId = await CreateVaultAsync(client, "My Test Vault");

        var listResp = await client.GetAsync("/vaults");
        Assert.Equal(HttpStatusCode.OK, listResp.StatusCode);

        var listBody = await listResp.Content.ReadAsStringAsync();
        using var listDoc = JsonDocument.Parse(listBody);

        Assert.Equal(JsonValueKind.Array, listDoc.RootElement.ValueKind);
        var ids = listDoc.RootElement.EnumerateArray()
            .Select(v => v.TryGetProperty("id", out var p) ? p.GetString() : null)
            .ToList();

        Assert.Contains(vaultId, ids);
    }

    /// <summary>
    /// User B must not see vaults created by User A (per-user isolation).
    /// Mutations killed: returning all vaults without filtering by userId/membership.
    /// </summary>
    [Fact]
    public async Task GetVaults_UserIsolation_UserCannotSeeOtherUsersVaults()
    {
        // Use a timestamp suffix to ensure unique user IDs even across test runs.
        var suffix = Guid.NewGuid().ToString("N")[..8];
        var userAId = $"vault-iso-a-{suffix}";
        var userBId = $"vault-iso-b-{suffix}";

        // User A creates a vault.
        using var clientA = AuthClient(userAId, $"{userAId}@example.com");
        var vaultAId = await CreateVaultAsync(clientA, $"Vault-{userAId}-Only");

        // User B lists their vaults — must not include user A's vault.
        using var clientB = AuthClient(userBId, $"{userBId}@example.com");
        var listResp = await clientB.GetAsync("/vaults");
        Assert.Equal(HttpStatusCode.OK, listResp.StatusCode);

        var listBody = await listResp.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(listBody);
        Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);

        // The returned IDs must not include user A's vault ID.
        var returnedIds = doc.RootElement.EnumerateArray()
            .Select(v => v.TryGetProperty("id", out var p) ? p.GetString() : null)
            .ToList();
        Assert.DoesNotContain(vaultAId, returnedIds);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // POST /vaults/{id}/invite — invite a member
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Inviting a member by email to an existing vault returns 200 or 204.
    /// Mutations killed: returning wrong status, not accepting valid invite.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_ValidEmail_Returns200Or204()
    {
        using var client = AuthClient("invite-owner-1", "iowner1@example.com");
        var vaultId = await CreateVaultAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/vaults/{vaultId}/invite",
            new { email = "teammate@example.com", role = "member" });

        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent,
            $"Expected 200 or 204 but got {(int)response.StatusCode}");
    }

    /// <summary>
    /// Inviting with a missing email field returns 400.
    /// Mutations killed: skipping email presence check.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_MissingEmail_Returns400()
    {
        using var client = AuthClient("invite-owner-2", "iowner2@example.com");
        var vaultId = await CreateVaultAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/vaults/{vaultId}/invite", new { role = "member" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Inviting with an invalid email format returns 400.
    /// Mutations killed: not validating email format.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_InvalidEmailFormat_Returns400()
    {
        using var client = AuthClient("invite-owner-3", "iowner3@example.com");
        var vaultId = await CreateVaultAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/vaults/{vaultId}/invite",
            new { email = "not-an-email", role = "member" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Inviting with an invalid role string returns 400.
    /// Mutations killed: accepting any role string without validation.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_InvalidRole_Returns400()
    {
        using var client = AuthClient("invite-owner-4", "iowner4@example.com");
        var vaultId = await CreateVaultAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/vaults/{vaultId}/invite",
            new { email = "teammate@example.com", role = "superadmin" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// A second invalid role to ensure the validation covers all cases.
    /// Mutations killed: only checking against one specific invalid role.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_AnotherInvalidRole_Returns400()
    {
        using var client = AuthClient("invite-owner-4b", "iowner4b@example.com");
        var vaultId = await CreateVaultAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/vaults/{vaultId}/invite",
            new { email = "teammate@example.com", role = "god" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    /// <summary>
    /// Accepted roles per PRD §9.7: owner, admin, member.
    /// Each must be accepted when called by the vault owner.
    /// Mutations killed: accepting only "member", blocking "owner"/"admin".
    /// </summary>
    [Theory]
    [InlineData("owner")]
    [InlineData("admin")]
    [InlineData("member")]
    public async Task PostVaultInvite_ValidRole_IsAccepted(string role)
    {
        using var client = AuthClient($"role-owner-{role}", $"ro-{role}@example.com");
        var vaultId = await CreateVaultAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/vaults/{vaultId}/invite",
            new { email = "teammate@example.com", role });

        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent,
            $"Expected 200 or 204 for role='{role}' but got {(int)response.StatusCode}");
    }

    /// <summary>
    /// Inviting to a non-existent vault returns 404.
    /// Mutations killed: accepting any vault ID without checking existence.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_NonExistentVault_Returns404()
    {
        using var client = AuthClient("invite-404-user", "i404@example.com");

        var response = await client.PostAsJsonAsync(
            "/vaults/vault-id-that-does-not-exist/invite",
            new { email = "teammate@example.com", role = "member" });

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // POST /vaults/{id}/rotate-key — key rotation
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Key rotation on an existing vault returns 200 or 204.
    /// PRD §9.7: revocation requires key rotation for future shared material.
    /// Mutations killed: returning wrong status, not accepting rotation request.
    /// </summary>
    [Fact]
    public async Task PostVaultRotateKey_ValidVault_Returns200Or204()
    {
        using var client = AuthClient("rotate-owner-1", "rowner1@example.com");
        var vaultId = await CreateVaultAsync(client);

        var payload = new
        {
            newWrappedKeyPerMember = new Dictionary<string, string>
            {
                ["rotate-owner-1"] = Convert.ToBase64String(new byte[32])
            }
        };

        var response = await client.PostAsJsonAsync(
            $"/vaults/{vaultId}/rotate-key", payload);

        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent,
            $"Expected 200 or 204 but got {(int)response.StatusCode}");
    }

    /// <summary>
    /// Key rotation on a non-existent vault returns 404.
    /// Mutations killed: accepting any vault ID for rotation.
    /// </summary>
    [Fact]
    public async Task PostVaultRotateKey_NonExistentVault_Returns404()
    {
        using var client = AuthClient("rotate-404-user", "r404@example.com");

        var response = await client.PostAsJsonAsync(
            "/vaults/non-existent-vault-id/rotate-key",
            new { newWrappedKeyPerMember = new Dictionary<string, string>() });

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Auth enforcement
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// GET /vaults without a token → 401.
    /// </summary>
    [Fact]
    public async Task GetVaults_WithoutToken_Returns401()
    {
        using var client = factory.CreateClient();
        var response = await client.GetAsync("/vaults");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// POST /vaults without a token → 401.
    /// </summary>
    [Fact]
    public async Task PostVaults_WithoutToken_Returns401()
    {
        using var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/vaults", new { name = "Test" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// POST /vaults/{id}/invite without a token → 401.
    /// </summary>
    [Fact]
    public async Task PostVaultInvite_WithoutToken_Returns401()
    {
        using var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync(
            "/vaults/any-vault-id/invite",
            new { email = "x@x.com", role = "member" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// POST /vaults/{id}/rotate-key without a token → 401.
    /// </summary>
    [Fact]
    public async Task PostVaultRotateKey_WithoutToken_Returns401()
    {
        using var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync(
            "/vaults/any-vault-id/rotate-key", new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
