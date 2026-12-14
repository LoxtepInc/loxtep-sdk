"""Product report submission (parity with Node client.session.submit_agent_report)."""

from unittest.mock import patch

from loxtep import LoxtepClient


def test_submit_agent_report_posts_and_defaults_client_surface():
    client = LoxtepClient(api_url="https://api.example.com", organization_id="org1")
    accepted = {
        "submission_id": "33333333-3333-4333-8333-333333333333",
        "status": "submitted",
        "message": "Report accepted.",
    }
    with patch.object(client._http, "post") as post:
        post.return_value = {"success": True, "data": accepted}
        result = client.session.submit_agent_report(
            {
                "title": "CLI list fails closed",
                "summary": "The list command exits before printing rows.",
                "what_happened": "Ran loxtep projects list after login.",
                "surface": "cli",
                "command_or_operation": "projects list",
            }
        )
    assert result == accepted
    post.assert_called_with(
        "/ai/agent-reports",
        {
            "title": "CLI list fails closed",
            "summary": "The list command exits before printing rows.",
            "what_happened": "Ran loxtep projects list after login.",
            "surface": "cli",
            "command_or_operation": "projects list",
            "client_surface": "sdk",
        },
    )
