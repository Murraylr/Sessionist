// PRD §9.7 / §13.10 – Audit log contract tests.
//
// GET /vaults/{id}/audit must return entries that contain:
//   - eventType (string, non-empty)
//   - objectId (or vaultId or profileId — at least one object reference)
//
// And must NEVER contain:
//   - cookies, localStorage, sessionStorage field names
//   - any plaintext session content
//   - cleartext profile blobs
//
// PRD §13.10: "Audit logs track events and object IDs, not plaintext session contents."
//
// Mutations killed by this class:
//   - Returning plaintext in audit entries → zero-knowledge field tests fail
//   - Omitting eventType → schema tests fail
//   - Omitting objectId reference → schema tests fail
//   - Not requiring auth → 401 tests fail
//   - Returning non-array → type check tests fail
//   - Including session data string values → substring check fails
//   - Not recording invite/rotation events → event-correlation tests fail

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Audit log contract tests (PRD §9.7 + §13.10).
/// </summary>
public sealed class AuditTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private HttpClient AuthClient(string userId = "audit-user-1", string email = "audit@example.com")
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken(userId, email));
        return client;
    }

    // Helper: create a vault and return its ID.
    private static async Task<string> CreateVaultAsync(HttpClient client, string name = "Audit Vault")
    {
        var resp = await client.PostAsJsonAsync("/vaults", new { name });
        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("id").GetString()!;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // GET /vaults/{id}/audit — basic structure
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Audit endpoint returns 200 with a JSON array.
    /// Mutations killed: returning wrong status, returning non-array.
    /// </summary>
    [Fact]
    public async Task GetAudit_AuthedUser_Returns200WithArray()
    {
        using var client = AuthClient("audit-struct-user", "ast@example.com");
        var vaultId = await CreateVaultAsync(client);

        var response = await client.GetAsync($"/vaults/{vaultId}/audit");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);
    }

    /// <summary>
    /// After creating a vault, the audit log must contain at least one entry.
    /// Mutations killed: not recording audit events on vault creation.
    /// </summary>
    [Fact]
    public async Task GetAudit_AfterVaultCreate_ContainsAtLeastOneEntry()
    {
        using var client = AuthClient("audit-create-user", "acr@example.com");
        var vaultId = await CreateVaultAsync(client, "Audit Create Test Vault");

        var response = await client.GetAsync($"/vaults/{vaultId}/audit");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(doc.RootElement.GetArrayLength() > 0,
            "Audit log must contain at least one entry after vault creation");
    }

    /// <summary>
    /// Each audit entry must contain a non-empty eventType string and at least
    /// one object reference field.
    /// PRD §9.7: "Audit log for shared profile create/update/use events."
    /// Mutations killed: omitting eventType, omitting objectId.
    /// </summary>
    [Fact]
    public async Task GetAudit_WhenEntriesExist_EachEntryHasEventTypeAndObjectId()
    {
        using var client = AuthClient("audit-schema-user", "asc@example.com");
        var vaultId = await CreateVaultAsync(client, "Schema Check Vault");

        var response = await client.GetAsync($"/vaults/{vaultId}/audit");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        foreach (var entry in doc.RootElement.EnumerateArray())
        {
            Assert.True(
                entry.TryGetProperty("eventType", out var eventTypeProp) &&
                eventTypeProp.ValueKind == JsonValueKind.String &&
                !string.IsNullOrWhiteSpace(eventTypeProp.GetString()),
                "Each audit entry must have a non-empty 'eventType' string (PRD §9.7)");

            bool hasObjectRef =
                entry.TryGetProperty("objectId", out _) ||
                entry.TryGetProperty("vaultId", out _) ||
                entry.TryGetProperty("profileId", out _);

            Assert.True(hasObjectRef,
                "Each audit entry must reference an object ID (PRD §13.10)");
        }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Zero-knowledge: no plaintext session data in audit entries
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Audit entries must NEVER expose plaintext session content fields.
    /// PRD §13.10: "Audit logs track events and object IDs, not plaintext session contents."
    /// Mutations killed: including cookies/localStorage/sessionStorage in audit response.
    /// </summary>
    [Fact]
    public async Task GetAudit_ResponseNeverContainsPlaintextSessionFields()
    {
        using var client = AuthClient("audit-zk-user", "azk@example.com");
        var vaultId = await CreateVaultAsync(client, "ZK Audit Vault");

        var response = await client.GetAsync($"/vaults/{vaultId}/audit");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        AssertNoPlaintextSessionFields(doc.RootElement, "audit response root");
    }

    /// <summary>
    /// Belt-and-suspenders: prohibited field name substrings must not appear in
    /// the raw response body string.
    /// Mutations killed: any accidental echo of session content as a raw string.
    /// </summary>
    [Fact]
    public async Task GetAudit_ResponseNeverContainsSessionContentInStringValues()
    {
        using var client = AuthClient("audit-raw-user", "araw@example.com");
        var vaultId = await CreateVaultAsync(client, "Raw Check Vault");

        var response = await client.GetAsync($"/vaults/{vaultId}/audit");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();

        var prohibitedSubstrings = new[]
        {
            "\"cookieValue\"",
            "\"storageValue\"",
            "\"sessionStorage\"",
            "\"localStorage\"",
            "\"cookies\"",
            "\"sessionContent\"",
            "\"cookieContent\"",
        };

        foreach (var prohibited in prohibitedSubstrings)
            Assert.DoesNotContain(prohibited, body, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// After an invite, the audit log must record the invite event.
    /// Mutations killed: only recording vault_created, not member_invited.
    /// </summary>
    [Fact]
    public async Task GetAudit_AfterInvite_ContainsInviteEvent()
    {
        using var client = AuthClient("audit-invite-user", "ainv@example.com");
        var vaultId = await CreateVaultAsync(client, "Invite Audit Vault");

        var inviteResp = await client.PostAsJsonAsync(
            $"/vaults/{vaultId}/invite",
            new { email = "newmember@example.com", role = "member" });
        Assert.True(
            inviteResp.StatusCode == HttpStatusCode.OK ||
            inviteResp.StatusCode == HttpStatusCode.NoContent,
            "Invite must succeed before checking audit log");

        var auditResp = await client.GetAsync($"/vaults/{vaultId}/audit");
        Assert.Equal(HttpStatusCode.OK, auditResp.StatusCode);

        var body = await auditResp.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.True(doc.RootElement.GetArrayLength() >= 2,
            "Audit log must have at least 2 entries after create+invite");

        var eventTypes = doc.RootElement.EnumerateArray()
            .Select(e => e.TryGetProperty("eventType", out var p) ? p.GetString() : null)
            .ToList();

        Assert.Contains(eventTypes, et =>
            et != null && et.Contains("invite", StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>
    /// After key rotation, the audit log must record the rotation event.
    /// Mutations killed: not recording key_rotated in the audit log.
    /// </summary>
    [Fact]
    public async Task GetAudit_AfterKeyRotation_ContainsRotationEvent()
    {
        using var client = AuthClient("audit-rotate-user", "arot@example.com");
        var vaultId = await CreateVaultAsync(client, "Rotation Audit Vault");

        await client.PostAsJsonAsync($"/vaults/{vaultId}/rotate-key", new { });

        var auditResp = await client.GetAsync($"/vaults/{vaultId}/audit");
        Assert.Equal(HttpStatusCode.OK, auditResp.StatusCode);

        var body = await auditResp.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        var eventTypes = doc.RootElement.EnumerateArray()
            .Select(e => e.TryGetProperty("eventType", out var p) ? p.GetString() : null)
            .ToList();

        Assert.Contains(eventTypes, et =>
            et != null && et.Contains("rotat", StringComparison.OrdinalIgnoreCase));
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Auth enforcement
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// Without a token, the audit endpoint returns 401.
    /// Mutations killed: not protecting the audit endpoint.
    /// </summary>
    [Fact]
    public async Task GetAudit_WithoutToken_Returns401()
    {
        using var client = factory.CreateClient();
        var response = await client.GetAsync("/vaults/test-vault-id/audit");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Helpers
    // ═══════════════════════════════════════════════════════════════════════════

    private static readonly HashSet<string> PlaintextSessionFieldNames =
        new(StringComparer.OrdinalIgnoreCase)
        {
            "cookies",
            "localStorage",
            "sessionStorage",
            "cookieValue",
            "storageValue",
            "cookieContent",
            "sessionContent",
        };

    private static void AssertNoPlaintextSessionFields(JsonElement element, string context)
    {
        if (element.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in element.EnumerateObject())
            {
                Assert.False(
                    PlaintextSessionFieldNames.Contains(property.Name),
                    $"PRD §13.10 violation: audit log must not contain plaintext session content. " +
                    $"Found prohibited field '{property.Name}' at {context}");

                AssertNoPlaintextSessionFields(property.Value, $"{context}.{property.Name}");
            }
        }
        else if (element.ValueKind == JsonValueKind.Array)
        {
            int i = 0;
            foreach (var item in element.EnumerateArray())
                AssertNoPlaintextSessionFields(item, $"{context}[{i++}]");
        }
    }
}
