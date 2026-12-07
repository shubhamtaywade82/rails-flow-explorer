module Api
  module V1
    class BudgetsController < ApplicationController
      def index
        render json: Budget.all
      end
    end
  end
end
