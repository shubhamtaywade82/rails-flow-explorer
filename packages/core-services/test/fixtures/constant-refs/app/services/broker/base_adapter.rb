module Broker
  class BaseAdapter
    Trade = Data.define(:symbol)
    def build
      Trade.new(symbol: "X")
    end
  end
end
