// Helper that produces cryptographically valid Bearer tokens for tests that
// need JWT authentication.  The signing key and issuer/audience must match
// exactly what Program.cs configures in its JWT bearer options so that the
// ASP.NET Core middleware will accept tokens produced here.
//
// PRD §13.9: "Short-lived JWT access + refresh."
// The constants below must stay in sync with Program.cs.

using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.IdentityModel.Tokens;

namespace Sessionist.Api.Tests.Helpers;

/// <summary>
/// Builds cryptographically signed HS256 Bearer tokens accepted by the
/// in-memory implementation's JWT middleware.
/// </summary>
public static class JwtHelper
{
    // Must match exactly the constants in Program.cs.
    public const string JwtSecret   = "sessionist-test-jwt-secret-256bits-padding!!";
    public const string JwtIssuer   = "sessionist";
    public const string JwtAudience = "sessionist-client";

    /// <summary>
    /// Returns "Bearer &lt;token&gt;" signed with HS256 using the same key as Program.cs.
    /// </summary>
    public static string BearerToken(string userId = "test-user-1", string email = "qa@example.com")
    {
        var key   = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(JwtSecret));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub,   userId),
            new Claim(JwtRegisteredClaimNames.Email, email),
        };

        var token = new JwtSecurityToken(
            issuer:             JwtIssuer,
            audience:           JwtAudience,
            claims:             claims,
            expires:            DateTime.UtcNow.AddHours(24),
            signingCredentials: creds);

        return "Bearer " + new JwtSecurityTokenHandler().WriteToken(token);
    }

    /// <summary>
    /// Returns "Bearer &lt;token&gt;" for a specific userId — useful when tests
    /// need to distinguish between different callers (e.g. vault owner vs member).
    /// </summary>
    public static string BearerTokenFor(string userId, string email)
        => BearerToken(userId, email);

    /// <summary>
    /// Returns a syntactically valid but wrongly signed Bearer token.
    /// The API must reject this with 401.
    /// </summary>
    public static string BadlySignedBearerToken(string userId = "attacker-1")
    {
        // Sign with a different key — same structure, wrong signature.
        var wrongKey  = new SymmetricSecurityKey(Encoding.UTF8.GetBytes("WRONG-KEY-different-signing-key-padding!!"));
        var creds     = new SigningCredentials(wrongKey, SecurityAlgorithms.HmacSha256);
        var claims    = new[] { new Claim(JwtRegisteredClaimNames.Sub, userId) };
        var token     = new JwtSecurityToken(
            issuer: JwtIssuer, audience: JwtAudience,
            claims: claims, expires: DateTime.UtcNow.AddHours(1),
            signingCredentials: creds);
        return "Bearer " + new JwtSecurityTokenHandler().WriteToken(token);
    }
}
