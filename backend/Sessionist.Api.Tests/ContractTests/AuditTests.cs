// PRD §9.7 / §13.10 – Audit log contracts.
//
// GET /vaults/{id}/audit must return entries that contain:
//   - event type (what happened)
//   - object IDs (which vault / profile ID was affected)
//
// And must NEVER contain:
//   - cookies
//   - localStorage values
//   - sessionStorage values
//   - any plaintext session content
//   - cleartext profile blobs
//
// This is the zero-knowledge audit requirement from PRD §13.10:
// "Audit logs track events and object IDs, not plaintext session contents."
//
// CURRENT STATUS: all tests FAIL (endpoint returns 501).
// TARGET: pass once the audit endpoint is implemented.

using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Audit log contract tests (PRD §9.7 + §13.10).
/// </summary>
public sealed class AuditTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    private HttpClient AuthClient()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken());
        return client;
    }

    // ─── GET /vaults/{id}/audit ──────────────────────────────────────────────

    /// <summary>
    /// Audit endpoint returns 200 with a JSON array.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task GetAudit_AuthedUser_Returns200WithArray()
    {
        using var client = AuthClient();

        var response = await client.GetAsync("/vaults/test-vault-id/audit");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);
    }

    /// <summary>
    /// Each audit entry must contain an event type and an object ID.
    /// (PRD §9.7: "Audit log for shared profile create/update/use events")
    /// This test verifies the schema when at least one entry exists.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task GetAudit_WhenEntriesExist_EachEntryHasEventTypeAndObjectId()
    {
        using var client = AuthClient();

        var response = await client.GetAsync("/vaults/test-vault-id/audit");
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

            // At least one of objectId / vaultId / profileId must be present.
            bool hasObjectRef =
                entry.TryGetProperty("objectId", out _) ||
                entry.TryGetProperty("vaultId", out _) ||
                entry.TryGetProperty("profileId", out _);

            Assert.True(
                hasObjectRef,
                "Each audit entry must reference an object ID (objectId, vaultId, or profileId) (PRD §13.10)");
        }
    }

    /// <summary>
    /// Audit entries must NEVER expose plaintext session content fields.
    /// PRD §13.10: "Audit logs track events and object IDs, not plaintext session contents."
    /// PRD §9.7: "without storing plaintext session contents."
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task GetAudit_ResponseNeverContainsPlaintextSessionFields()
    {
        using var client = AuthClient();

        var response = await client.GetAsync("/vaults/test-vault-id/audit");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        // Walk every JSON node and assert no plaintext session content fields appear.
        AssertNoPlaintextSessionFields(doc.RootElement, "audit response root");
    }

    /// <summary>
    /// Audit entries must not contain raw cookie or storage values inline.
    /// We also check that the string values themselves don't look like
    /// serialised cookie / storage blobs (belt-and-suspenders against the
    /// server accidentally echo-ing the payload back).
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task GetAudit_ResponseNeverContainsSessionContentInStringValues()
    {
        using var client = AuthClient();

        var response = await client.GetAsync("/vaults/test-vault-id/audit");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();

        // Guard against any of the PRD §14.3 prohibited data appearing in the
        // raw response body as substrings (crude but catches accidental leaks).
        var prohibitedSubstrings = new[]
        {
            "\"cookieValue\"",
            "\"storageValue\"",
            "\"sessionStorage\"",
            "\"localStorage\"",
            "\"cookies\"",
        };

        foreach (var prohibited in prohibitedSubstrings)
        {
            Assert.DoesNotContain(
                prohibited,
                body,
                StringComparison.OrdinalIgnoreCase);
        }
    }

    /// <summary>
    /// Without a token, the audit endpoint returns 401.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task GetAudit_WithoutToken_Returns401()
    {
        var response = await _client.GetAsync("/vaults/test-vault-id/audit");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────

    /// <summary>
    /// Prohibited field names per PRD §13.10 + §14.3.
    /// These must NEVER appear in audit log JSON responses.
    /// </summary>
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
            {
                AssertNoPlaintextSessionFields(item, $"{context}[{i++}]");
            }
        }
    }
}
