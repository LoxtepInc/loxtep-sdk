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


def test_publish_declarations_posts_named_files_and_reports_removal_and_rename():
    http = Mock()
    http.post.return_value = {
        "data": {
            "dry_run": True,
            "wrote": False,
            "workflow_writes": 0,
            "publication_plan": PLAN,
            "affected": [],
        }
    }
    api = WorkflowsApi(http)
    result = api.publish_declarations(
        "project",
        targets=["schemas/orders.json"],
        project_files=FILES,
        dry_run=True,
        publication_mode="strict",
    )
    http.post.assert_called_once_with(
        "/workflows/projects/project/declarations",
        {
            "targets": ["schemas/orders.json"],
            "project_files": FILES,
            "dry_run": True,
            "publication_mode": "strict",
        },
    )
    assert "workflow" not in http.post.call_args.args[1]
    assert result["wrote"] is False
    assert result["workflow_writes"] == 0

    api.publish_declarations("project", targets=["contracts/orders.json"])
    http.post.assert_called_with(
        "/workflows/projects/project/declarations",
        {"targets": ["contracts/orders.json"]},
    )

    http.post.side_effect = RuntimeError("publication_removal_unsupported")
    with pytest.raises(RuntimeError, match="publication_removal_unsupported"):
        api.publish_declarations(
            "project",
            targets=["schemas/orders.json"],
            project_files=FILES,
            dry_run=False,
            remove_targets=["schemas/orders.json"],
        )
    removal = http.post.call_args.args
    assert removal[0] == "/workflows/projects/project/declarations"
    assert removal[1]["remove_targets"] == ["schemas/orders.json"]
    assert "workflow.json" not in removal[1]

    http.post.side_effect = RuntimeError("publication_rename_unsupported")
    with pytest.raises(RuntimeError, match="publication_rename_unsupported"):
        api.publish_declarations(
            "project",
            targets=["schemas/orders.json"],
            renames=[{"from": "schemas/orders.json", "to": "schemas/purchases.json"}],
        )
    rename = http.post.call_args.args[1]
    assert rename["renames"] == [{"from": "schemas/orders.json", "to": "schemas/purchases.json"}]
    assert "dry_run" not in rename
    assert "remove_targets" not in rename


@pytest.mark.asyncio
async def test_async_publish_declarations_matches_the_sync_body():
    http = Mock()
    http.post = AsyncMock(
        return_value={
            "data": {
                "dry_run": False,
                "wrote": False,
                "workflow_writes": 0,
                "publication_plan": PLAN,
                "affected": [],
            }
        }
    )
    api = AsyncWorkflowsApi(http)
    await api.publish_declarations(
        "project",
        targets=["schemas/orders.json"],
        project_files=FILES,
        publication_mode="strict",
        expected_plan_digest="digest-1",
        expected_content_hashes={"schemas/orders.json": "hash-1"},
        dry_run=False,
    )
    http.post.assert_awaited_once_with(
        "/workflows/projects/project/declarations",
        {
            "targets": ["schemas/orders.json"],
            "project_files": FILES,
            "publication_mode": "strict",
            "expected_plan_digest": "digest-1",
            "expected_content_hashes": {"schemas/orders.json": "hash-1"},
            "dry_run": False,
        },
    )
