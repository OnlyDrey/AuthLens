"""Fail-closed active CI trigger, permissions, Windows-only and .NET structure contracts. No API calls."""
from pathlib import Path
import re
import yaml

ROOT = Path(__file__).resolve().parents[1]


class WorkflowLoader(yaml.BaseLoader):
    """Keep `on` a string while refusing application-specific YAML tags."""

    def construct_object(self, node, deep=False):
        if node.tag not in {'tag:yaml.org,2002:str', 'tag:yaml.org,2002:seq', 'tag:yaml.org,2002:map'}:
            raise yaml.constructor.ConstructorError(None, None, 'Unsupported workflow YAML tag', node.start_mark)
        return super().construct_object(node, deep=deep)


def check(root=ROOT):
    workflows = sorted((root / '.github/workflows').glob('*.y*ml'))
    assert [p.name for p in workflows] == ['validate.yml'], 'Only the main-push validation workflow may be active'
    raw = workflows[0].read_text(encoding='utf-8')
    data = yaml.load(raw, Loader=WorkflowLoader)  # noqa: S506 restricted BaseLoader constructs only str/list/dict
    assert data['on'] == {'push': {'branches': ['main']}}, 'CI must run only on push to main'
    assert data['permissions'] == {'contents': 'read'}, 'CI must not publish or deploy'
    assert set(data['jobs']) == {'frontend', 'backend', 'browser'}
    assert not re.search(r'ubuntu-latest|linux|matrix\.os', raw, re.IGNORECASE), 'CI must be Windows-only with no Ubuntu/Linux runners or OS matrix'
    for name, job in data['jobs'].items():
        assert job.get('runs-on') == 'windows-latest', f'{name}: every active CI job must run on windows-latest'
        assert 'matrix' not in (job.get('strategy') or {}), f'{name}: OS matrix is forbidden in Windows-only CI'
        assert 'timeout-minutes' in job, f'{name}: bounded job required'
        assert not {'permissions', 'environment', 'secrets'} & job.keys(), f'{name}: unexpected privileged job'
        for step in job['steps']:
            if action := step.get('uses'):
                assert re.fullmatch(r'actions/[a-z-]+@[a-f0-9]{40}', action), f'Unpinned action: {action}'
            condition = step.get('if', '')
            assert not re.search(r"runner\.os\s*==\s*'Linux'", condition, re.IGNORECASE), f'{name}: Linux-only step condition is forbidden'
            command = step.get('run', '')
            assert not re.search(
                r'legacy/v1|scripts/build\.py|requirements-dev\.txt|workflow_dispatch|gh release|docker push|Install-AuthLens\.ps1|Deploy-AuthLens\.ps1|deploy-windows\.test\.sh|--with-deps|\bpython3\b',
                command,
            ), f'{name}: obsolete, Linux-only, installing or publishing command'
            if step.get('uses', '').startswith('actions/upload-artifact@'):
                artifact_name = (step.get('with') or {}).get('name', '')
                assert 'matrix' not in artifact_name, f'{name}: artifact name must not depend on removed matrix variables'
    backend_runs = '\n'.join(step.get('run', '') for step in data['jobs']['backend']['steps'])
    assert 'NativeAcceptance' in backend_runs, 'backend: Pester CI runs must exclude NativeAcceptance suites'
    print('Workflow YAML, main-only triggers, Windows-only runners, pinned actions, read-only permissions and .NET job contracts passed.')


if __name__ == '__main__':
    check()
