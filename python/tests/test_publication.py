from unittest.mock import AsyncMock, Mock

import pytest

from loxtep.workflows import AsyncWorkflowsApi, WorkflowsApi

FILES = {"schemas/orders.json": {"name": "Orders", "version": "1.0.0"}}
PLAN = {"declarations": [], "skipped_files": [], "plan_digest": "digest-1"}


def test_resolve_plan_and_strict_save_post_only_set_fields():
    http = Mock()
    http.post.return_value = {"data": PLAN}
    api = WorkflowsApi(http)

    api.resolve_publication_target("project", name="Orders", domain_id="domain-1")
    http.post.assert_called_with(
        "/workflows/projects/project/publication-resolution",
        {"name": "Orders", "domain_id": "domain-1"},
    )

    api.plan_publication("project", files=FILES, publication_mode="strict")
    http.post.assert_called_with(
        "/workflows/projects/project/publication-plan",
        {"files": FILES, "publication_mode": "strict"},
    )

    http.post.return_value = {"data": {"success": True, "workflow_id": "watch", "created_entities": []}}
    api.save_workflow_bundle(
        "project",
        FILES,
        publication_mode="strict",
        expected_plan_digest="",
        expected_content_hashes={"schemas/orders.json": "hash-1"},
    )
    http.post.assert_called_with(
        "/workflows/projects/project/workflow-bundle",
        {
            "files": FILES,
            "dry_run": False,
            "publication_mode": "strict",
            "expected_plan_digest": "",
            "expected_content_hashes": {"schemas/orders.json": "hash-1"},
        },
    )

    api.save_workflow_bundle("project", FILES, dry_run=True)
    http.post.assert_called_with(
        "/workflows/projects/project/workflow-bundle",
        {"files": FILES, "dry_run": True},
    )


@pytest.mark.asyncio
async def test_async_plan_and_strict_save_match_the_sync_body():
    http = Mock()
    http.post = AsyncMock(return_value={"data": PLAN})
    api = AsyncWorkflowsApi(http)

    await api.plan_publication("project", files=FILES, publication_mode="strict")
    http.post.assert_awaited_with(
        "/workflows/projects/project/publication-plan",
        {"files": FILES, "publication_mode": "strict"},
    )

    http.post.return_value = {"data": {"success": True, "workflow_id": "watch", "created_entities": []}}
    await api.save_workflow_bundle(
        "project",
        FILES,
        dry_run=False,
        publication_mode="strict",
        expected_plan_digest="digest-1",
    )
    http.post.assert_awaited_with(
        "/workflows/projects/project/workflow-bundle",
        {
            "files": FILES,
            "dry_run": False,
            "publication_mode": "strict",
            "expected_plan_digest": "digest-1",
        },
    )
