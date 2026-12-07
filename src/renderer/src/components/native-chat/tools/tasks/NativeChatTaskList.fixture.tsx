import { defineFixture } from '@/component-fixtures/component-fixture'
import type { NativeChatTaskList as TaskList } from '../../../../../../shared/native-chat/input/task-lists/native-chat-task-list'
import { NativeChatTaskList } from './NativeChatTaskList'

const activeList: TaskList = {
  tasks: [
    { content: 'Update effort tier blue-to-violet colors', status: 'completed' },
    { content: 'Verify light and dark screenshots', status: 'completed' },
    { content: 'Run lint, typecheck, and unit tests', status: 'completed' },
    {
      content: 'Build, sign, install, and launch app',
      activeForm: 'Build, sign, install, and launch app',
      status: 'in_progress'
    },
    { content: 'Write report and update tracking docs', status: 'pending' }
  ]
}

const completedList: TaskList = {
  tasks: activeList.tasks.map((task) => ({ ...task, status: 'completed' }))
}

function TaskListFixture({ list }: { list: TaskList }): React.JSX.Element {
  return (
    <div className="native-chat-appearance bg-background p-6">
      <div className="mx-auto max-w-2xl">
        <NativeChatTaskList list={list} active />
      </div>
    </div>
  )
}

export const active = defineFixture({
  width: 720,
  render: () => <TaskListFixture list={activeList} />
})

export const completed = defineFixture({
  width: 720,
  render: () => <TaskListFixture list={completedList} />
})
