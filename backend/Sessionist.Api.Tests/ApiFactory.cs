// Shared WebApplicationFactory for all integration tests.
// Uses the Program from Sessionist.Api (top-level statements + "public partial class Program {}" seam).

using Microsoft.AspNetCore.Mvc.Testing;

namespace Sessionist.Api.Tests;

/// <summary>
/// Spins up the real ASP.NET Core pipeline in-memory.
/// Tests that exercise auth use per-test clients with real JWT headers via JwtHelper.
/// </summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    // The JWT signing constants are in sync with JwtHelper.cs and Program.cs.
    // No WebApplicationFactory overrides needed: the API is configured at startup
    // using the same constants that JwtHelper uses to produce tokens.
}
