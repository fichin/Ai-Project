import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useToast } from '../toast/useToast'
import { APPLICATIONS_QUERY_KEY, updateApplicationRequest } from './applicationsApi'
import { PIPELINE_STATUSES } from './pipelineStatuses'

const MOVE_MUTATION_KEY = ['applications', 'move']

function withStatus(applications, id, status) {
  return (applications ?? []).map((application) => (application.id === id ? { ...application, status } : application))
}

function labelOf(statusId) {
  return PIPELINE_STATUSES.find((status) => status.id === statusId)?.label ?? statusId
}

// Moves a card to another column at once (optimistic), saves it, and puts it
// back with an error toast if the server refuses.
export function useMoveApplication() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()

  return useMutation({
    mutationKey: MOVE_MUTATION_KEY,
    mutationFn: ({ application, status }) => updateApplicationRequest(application.id, { status }),

    onMutate: async ({ application, status }) => {
      // A refetch already on its way carries the list from before this move;
      // cancel it, or it lands a moment later and puts the card back.
      await queryClient.cancelQueries({ queryKey: APPLICATIONS_QUERY_KEY })
      queryClient.setQueryData(APPLICATIONS_QUERY_KEY, (list) => withStatus(list, application.id, status))
      return { previousStatus: application.status }
    },

    // Only this card goes back. Restoring a snapshot of the whole list would
    // also undo any other card moved while this request was in flight.
    onError: (error, { application, status }, context) => {
      queryClient.setQueryData(APPLICATIONS_QUERY_KEY, (list) => withStatus(list, application.id, context.previousStatus))
      showToast({
        tone: 'error',
        message: `Couldn't move ${application.jobPosting.company} to ${labelOf(status)}. ${error.message}`,
      })
    },

    // Refetch once the last move has finished. An earlier refetch could
    // return before a later move is saved and put that card back for a moment.
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: MOVE_MUTATION_KEY }) === 1) {
        return queryClient.invalidateQueries({ queryKey: APPLICATIONS_QUERY_KEY })
      }
      return undefined
    },
  })
}
